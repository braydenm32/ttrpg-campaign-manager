import { MapHitBox } from '../fighters'
import { MarkLine } from '../markLine'
import { NothingHere } from '../NothingHere'
import { gameOf, thresholdsOf } from '../sheetSetup'
import { useGameSystem } from '../gameSystem'
import { binPin, deletedNote } from '../bin'
import { DeleteMapButton } from '../deleteAsk'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help, type HelpTopic } from '../help'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Circle, ImageOverlay, MapContainer, Marker, Polygon, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DraftText, VisibilityBadge } from '../components'
import { SHOW_MAP, ShowMapButton } from '../showing'
import '../liveMap.css'
import { RoomForNames } from '../mapNames'
import { WholeMapButton } from '../wholeMap'
import { MapOpens } from '../mapOpening'
import { MapPicture } from '../mapPicture'
import { ALL_DARK, useAllDark } from '../seenGround'
import { pinsWithMap } from '../pinsWithMap'
import { useReview, VisibilityControl } from '../reveal'
import { sessionInHand } from '../threads'
import { goToScene } from '../sceneCards'
import { useFrameContext } from '../Sidebar'
import { mapKey, numberPins, type KeyEntry } from '../mapKey'
import { toast } from '../undo'
import { db, kindLabel, ENTITY_TYPES, newId, type Entity, type FogShape, type LineKind, type Pin, type PictureLayer, type PinWhen, type World, type WorldMap, type Asset } from '../db'
import { useAssetUrl, useFromAddress, usePicture, useVisibleEntities, useWorld } from '../hooks'
import { CANT_KEEP_PICTURES, useCantKeepPictures } from '../pictures'
import { Markdown } from '../Markdown'
import { StatusBadge, statusIcon } from '../status'
import { TextEditor } from '../TextEditor'
import { SecretNamesWarning } from '../SecretNamesWarning'
import { useViewMode } from '../viewMode'
import { circleShape, fogChangedHere, fogOverlay, pinRevealed, playersImageId, rectShape, removeFog, renderPlayerFog } from '../fog'
import { Ico, TypeIcon } from '../icons'
import { ArrowClockwise, ArrowCounterClockwise, Circle as Circle_, CloudFog, Crosshair, DoorOpen, DownloadSimple, Eye, EyeClosed, FilmStrip, Flag, FlagPennant, HandPalm, Hexagon, LineSegments, ListNumbers, Lock, MapPin, NavigationArrow, Path, PencilLine, PencilSimple, Play, Polygon as PolygonIcon, Printer, Rectangle, Ruler, Shapes, SlidersHorizontal, Stack, Sun, Tag, Television, UserCircle } from '@phosphor-icons/react'
import { MeasureBar, ScaleSetting } from '../mapMeasure'
import { GridLines, SquaresSetting, toPicture } from '../mapGrid'
import { fogHexes, HexBar, HexesSetting, HexLines, hexOfPoint, hexSeen, useHexes } from '../hexcrawl'
import { pinSpot, TripBar, type TripStop } from '../mapTrip'
import { isPlace } from '../nesting'
import { PlacePrompt } from '../placePrompt'
import { askOnPlace, mapKindUnder, pinLink, setAskOnPlace } from '../placeLink'
import { PagePicker } from '../PagePicker'
import { putRoomNumber, RoomNumbersTick } from '../roomNumbers'
import { NewDrawnMap } from '../newDrawnMap'
import { clearShapes, gmIdOf, marksKey, useLiveSession, sendPing, sendRuler, sendShape, useShapes, useTable, wipeStrokes, type ShapeKind } from '../cloud/table'
import {
  convertSpots,
  DEFAULT_SPEED,
  feetOf,
  feetThisTurn,
  fighterOf,
  markerToTokens,
  NO_TALLY,
  namedForPage,
  partyTokensOf,
  placePartyTokens,
  placeToken,
  playersOf,
  realName,
  setTokensStartHidden,
  sideOf,
  speedOf,
  tallyMove,
  untallyMove,
  tokenFor,
  tokenGround,
  tokenPatch,
  tokensOf,
  tokensStartHidden,
  tokensToMarker,
  turnKey,
  liveHealth,
  type TokenPlace,
  type TurnTally,
} from '../mapTokens.ts'
import { DrawCatcher, ShareRulerSwitch, StoreDrawings, useLineCounts, useStrokeDrag, type DrawnOn, type DrawPlace } from '../mapDrawings'
import { GM_COLOUR, insidePicture, markBy, RULER_AGAIN, rulerShared, rulerWords, type DrawWay, type MarkBy, type MarkToken, type Pen, type Point as MarkPoint } from '../tableMarks'
import { useAuthSession } from '../cloud/auth'
import { isLiveMap } from '../liveMap'
import { AllToolsSheet, MapDock, ToolSheet, useMapBar, useNarrow, type MapTool } from '../mapPhoneTools'
import { fightPlayersSee, sameSpot } from '../tokenMoves'
import { moveToken } from '../tableReferee'
import { useCharacterOwners } from '../players/owners'
import { isTurnOf, TokensLayer, tokenView } from '../mapTokens.tsx'
import { CanDrawSwitch, TokenRulesSwitches, TokensBar, TokensMore, TokensPanel, type Armed } from '../mapTokensPanel'
import { fightFromTokens } from '../tokensFight'
import { AsPlayersSwitch, AsPlayersView } from '../asPlayers'
import { partyOf } from '../sessions'
import { editLectern, stepTurn } from '../playing'
import { NoNumberLine } from '../noNumber'
import { initiativeOrder } from '../encounters'
import { fightRule } from '../initiativeRules'
import { feetToPixels, Pings, SHAPE_KINDS, ShapesLayer, shapeColour, shapeName, snapShape } from '../mapShapes'
import { useMe } from '../atTheTable'
import { copyTail, idHere, pagePath, worldPath } from '../paths'
import { MapUpLink } from '../mapUp'
import { nameKey, paintedSpots, writtenOn } from '../paintedNames'
import { ExportMap } from '../ExportMap'
import { drawingOn, hasSecrets, toClassic, underlayOf } from '../mapDrawing'
import { addFogShapes as addFogShapesTo, roomShapesAt } from '../fogAt'
import { DrawOnPicture, TakeDrawingOff } from '../drawOnPicture'
import { DarkReach } from '../darkReach'
import { Flames } from '../flames'
import type { LightLook } from '../lightColour'
import { addLight, DarkLayer, LightBar, LightMarkers, lightNote } from '../mapLightBar'
import { MapSideSwitch, PlayersSeePanel, useMapSide, type MapSide } from '../mapToolbar'
import { DarkSight, NobodyToLook, TheySeeBox, UncoverChoice } from '../partyView'
import { uncoveringOf } from '../mapSight'
import { doorsOf, fileWallsOf } from '../mapDoors'
import { DoorBadges, DoorsNote } from '../mapDoorsLayer'
import { usePinKeys } from '../mapPinKeys'
import { pinGlyph } from '../pinGlyph'
import { CarryBar, CarryKeys, focusOn, MoveButton, useCarry, type Movable } from '../mapMove'
import { carriedLights, carriedOf, lit, type LightKind } from '../mapLight'
import { canSeeMap, useVisibleMaps } from '../counts'
import { fitUnit, joinsToPins, lineEnds, lineLength, PinLine, PinRealm, RealmNameAt, Reshape, setJoinsToPins } from '../mapLines'
import { isRealm, LINE_KINDS, LINE_WIDTHS, lineLook, PIN_COLOUR_NAMES, PIN_COLOURS, realmNameSpot, REALM_LAYER, smooth, snapTo, widthOf } from '../mapLineKinds'
import { LayersBar, LayersPanel } from '../mapLayers'
import { hiddenLayers, layerOf, layersElsewhere, layersOf, NO_LAYER } from '../mapLayerList'
import { useWords } from '../building'
import { ageAt, agesOf, atParam, changeList, dayText, eventsOnBar, existsAt, hasTime, keptBack, movePatch, nowDay, pinAt, playersPin, readAt, shapeAt, spanText, stageAt, startOf, timeRange, whenOfDay, withAges } from '../mapTime'
import { AgesSetting } from '../mapAges'
import { PictureLayers } from '../pictureLayersPanel'
import { liftWords, pictureKey, pictureWords, picturesOver, shownPictures, solidOf, takesPictures, visiblePictures } from '../pictureLayerList'
import { neverForPlayers, ownPictures, picturesOn } from '../mapPictures'
import { PinTimes, TimeBar } from '../mapTimeBar'
import { LiftLayer, useLifts } from '../liftLayer'
import { PARTY_LABEL, partyPinOf, putParty } from '../partyMarker'
import { partyIcon } from '../partyIcon'
import { RevealToPicker, useWorldPlayers } from '../players/Secrets'
import { fogOff, isSeen, outOfSight, sightWrite, useMapOpenHere } from '../partySight'
import { sure } from '../review'
import { forDevice, onTouch } from '../onPhone'
import { canPrint, PRINT_ELSEWHERE } from '../appKind'
import { MapOutBox, MapOutMenu, mapOutName } from '../mapOut'
import { PrintElsewhere } from '../printButton'

type Tool = 'select' | 'light' | 'pin' | 'party' | 'hex' | 'region' | 'line' | 'fog-rect' | 'fog-shape' | 'fog-circle' | 'fog-room' | 'measure' | 'ping' | 'trip' | 'grid-mark' | 'shape' | 'tokens' | 'draw'
/** The tools of each side of Build | Play (src/mapToolbar.tsx); Select and What players see's own (the fog's, the light) are on both. */
const BUILD_TOOLS: Tool[] = ['pin', 'region', 'line', 'party', 'hex', 'grid-mark']
const PLAY_TOOLS: Tool[] = ['measure', 'trip', 'ping', 'draw', 'tokens', 'shape']
const toolSideOf = (t: Tool): MapSide | undefined => (BUILD_TOOLS.includes(t) ? 'build' : PLAY_TOOLS.includes(t) ? 'play' : undefined)
const COLORS = PIN_COLOURS
/** Names show on the map from this far in past "whole map in view" (zoom steps), so a zoomed-out map isn't covered in labels. */
const NAMES_FROM = 0.5

/** Whether pin names show on a map (they do unless turned off), remembered per map on this device. */
function useShowNames(mapId: string) {
  const key = `atlas.mapNames.${mapId}`
  const [on, set] = useState(() => {
    try {
      return localStorage.getItem(key) !== '0'
    } catch {
      return true
    }
  })
  const setOn = (v: boolean) => {
    set(v)
    try {
      if (v) localStorage.removeItem(key)
      else localStorage.setItem(key, '0')
    } catch {
      // private window or blocked storage: it just isn't remembered
    }
  }
  return [on, setOn] as const
}

/**
 * Where the party is now: the scene's place, from the live table (a joined world) or, on the GM's
 * own device, the Lectern of the session in hand. Only a place the viewer can see counts, so the
 * player view never learns of a GM-only one. Returns the place and everything it sits inside.
 */
function useWhereWeAre(world: World | null | undefined, entities: Entity[], sceneFromTable?: string) {
  const own = !!world && !world.shared
  const sceneId =
    useLiveQuery(async () => {
      if (!own) return ''
      const [sessions, campaigns] = await Promise.all([db.sessions.where({ worldId: world!.id }).toArray(), db.campaigns.where({ worldId: world!.id }).toArray()])
      return sessionInHand(campaigns, sessions)?.lectern?.sceneId ?? ''
    }, [own, world?.id]) ?? ''
  const byId = new Map(entities.map((e) => [e.id, e]))
  const id = sceneFromTable ? entities.find((e) => gmIdOf(e.id) === sceneFromTable)?.id : sceneId
  const place = id ? byId.get(id) : undefined
  const around: string[] = []
  for (let p = place; p && around.length < 12; p = p.parentId ? byId.get(p.parentId) : undefined) around.push(p.id)
  return { place, around }
}

const NO_PATCHES: never[] = []

export default function MapView() {
  const { worldId } = useWorld()
  const { mapId = '' } = useParams()
  const { isGM } = useViewMode()
  // The GM's link to a map opens in a player's copy too, and a player's link for the GM.
  const map = useFromAddress('maps', mapId)
  // previewing as a player shows their copy of a map with secrets on it, already fogged when there is a
  // fogged copy (so the uncovered map never flashes up before the fog is laid over it)
  const { url, file, missing } = usePicture(map ? (isGM ? map.imageId : map.fog?.on && map.fog.imageId ? map.fog.imageId : playersImageId(map)) : undefined)

  if (map === undefined) return null
  if (map === null || map.worldId !== worldId || !canSeeMap(map, isGM)) return <NothingHere what="map" />
  if (!url) return <MapWaits missing={missing} />
  return <MapEditor key={map.id} map={map} url={url} file={file} />
}

/** A map whose picture isn't here: still being read, still on its way, or not to come (a browser that keeps no pictures). */
function MapWaits({ missing }: { missing: boolean }) {
  const cant = useCantKeepPictures(missing)
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!missing) return
    const timer = setTimeout(() => setLate(true), 8000)
    return () => clearTimeout(timer)
  }, [missing])
  return <div className="loading">{cant ? CANT_KEEP_PICTURES : missing && late ? 'This map’s picture isn’t on this device. If it is still on its way, it shows here by itself.' : 'Loading map…'}</div>
}

function MapEditor({ map, url, file }: { map: WorldMap; url: string; file?: Asset }) {
  const { worldId, world } = useWorld()
  const { isGM, canSee, previewAs } = useViewMode()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const entities = useVisibleEntities(worldId)
  // Previewing as one player: the pins revealed to them alone are theirs to see too.
  const asId = previewAs?.userId
  // A worldbuilding world has no party to put on its maps.
  const words = useWords()
  const building = words.building
  const fog = map.fog?.on ? map.fog : undefined
  // Players never see pins under the fog (the server holds them back too).
  // Nor a date still to come in the world, or one the GM keeps Private (playersPin: the server does the same).
  const today = world?.calendar
  const stored = useLiveQuery(
    async () => {
      const list = await db.pins
        .where({ mapId: map.id })
        .filter((p) => (canSee(p.visibility) || (!!asId && !!p.revealedTo?.includes(asId))) && (isGM || pinRevealed(fog, p)))
        .toArray()
      return isGM ? list : list.flatMap((p) => playersPin(p, today) ?? [])
    },
    [map.id, isGM, fog, today, asId],
  )
  // (an earlier picture of the map players have travels as a pin with no place, and is never one of the map's pins: src/mapPictures.ts)
  const everyPin = useMemo(() => (stored ?? []).filter((p) => !p.picture), [stored])
  // Tokens (src/mapTokens.ts) are table play, drawn by a layer of their own: never one of the map's
  // own pins (its key and numbers, layers, the time bar, trips, "What is here?", the pin editor).
  const allPins = useMemo(() => everyPin.filter((p) => !p.token), [everyPin])
  const tokenPins = useMemo(() => tokensOf(everyPin), [everyPin])
  const allMaps = useVisibleMaps(worldId)
  const [tool, setTool] = useState<Tool>('select')
  const [draft, setDraft] = useState<[number, number][]>([])
  const [measure, setMeasure] = useState<[number, number][]>([])
  const [trip, setTrip] = useState<TripStop[]>([])
  // Pings travel on the live link: a synced world for the GM, a joined one for a player.
  const cloudId = world?.shared?.memberOf ?? (world && !world.shared && world.cloud?.enabled ? world.id : undefined)
  const { pings, table } = useTable(cloudId)
  const me = useMe(world ?? ({ id: '' } as never))
  const gmMapId = gmIdOf(map.id)
  // Spell shapes: the GM's own world (synced or not), or a player in a world they joined.
  const marks = marksKey(worldId, cloudId)
  const shapes = useShapes(marks, gmMapId)
  // Spell shapes are for a game: a worldbuilding world's maps have none (the owner's 6a).
  const canShape = isGM ? !world?.shared && !building : !!world?.shared?.memberOf
  const [shapeKind, setShapeKind] = useState<ShapeKind>('circle')
  const [shapeFeet, setShapeFeet] = useState<Record<string, number>>({})
  const feet = shapeFeet[shapeKind] ?? SHAPE_KINDS.find((k) => k.kind === shapeKind)!.feet
  const [shapeStart, setShapeStart] = useState<[number, number]>()
  const [aim, setAim] = useState<[number, number]>()
  const shapeSize = feetToPixels(map, feet)
  const lineWidth = feetToPixels(map, 5)
  // A shape on a map players can't see stays on this screen, so its id never goes out (as a ping does).
  const shapeHere = isGM && map.visibility !== 'players'
  const placeShape = (pos: [number, number]) => {
    if (!shapeSize) return
    const at = snapShape(map, shapeKind, pos, shapeSize)
    if ((shapeKind === 'cone' || shapeKind === 'line') && !shapeStart) return setShapeStart(at)
    const shape = { mapId: gmMapId, kind: shapeKind, size: shapeSize, label: `${feet} ft`, who: isGM ? 'GM' : me.who }
    const placed = shapeStart ? { ...shape, at: shapeStart, to: pos, ...(shapeKind === 'line' && lineWidth ? { width: lineWidth } : {}) } : { ...shape, at }
    setShapeStart(undefined)
    void sendShape(marks, placed, shapeHere)
  }
  const preview =
    tool === 'shape' && shapeSize && aim
      ? shapeStart
        ? { kind: shapeKind, at: shapeStart, to: aim, size: shapeSize, width: lineWidth }
        : shapeKind === 'circle' || shapeKind === 'square'
          ? { kind: shapeKind, at: snapShape(map, shapeKind, aim, shapeSize), size: shapeSize }
          : undefined
      : undefined
  const [showSettings, setShowSettings] = useState(false)
  // What players see (12b): the fog, how it lifts and the light in one panel beside the map (src/mapToolbar.tsx).
  const [seeOpen, setSeeOpen] = useState(false)
  // "As players see it" in What players see: the map drawn as players get it, on this screen only (src/asPlayers.tsx).
  const [asPlayers, setAsPlayers] = useState(false)
  const [lightKind, setLightKind] = useState<LightKind>('torch')
  const [lightLook, setLightLook] = useState<LightLook>({})
  const [pickedLight, setPickedLight] = useState<string>()
  // The Hexes tool: the hex picked (by its number), and whether a tap uncovers it too.
  const hx = useHexes(map)
  const [hexPicked, setHexPicked] = useState<string>()
  const [uncoverOnTap, setUncoverOnTap] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [drawOn, setDrawOn] = useState(false)
  const [takingOut, setTakingOut] = useState(false)
  const exportDrawing = useMemo(() => (map.drawing ? toClassic(map.drawing) : undefined), [map.drawing])
  const [fogMode, setFogMode] = useState<'reveal' | 'hide'>('reveal')
  const [fogCorner, setFogCorner] = useState<[number, number]>()
  const [fogSize, setFogSize] = useState(0.06)
  const [roomNote, setRoomNote] = useState('')
  const [showNames, setShowNames] = useShowNames(map.id)
  const [zoomedIn, setZoomedIn] = useState(false)
  // On a phone the tools are a bar along the foot of the map and a sheet of the rest (src/mapPhoneTools.tsx).
  const phone = useNarrow()
  const [allOpen, setAllOpen] = useState(false)
  // on a touch screen with names off, the first tap on a pin shows its name and the second opens it
  const touch = useMemo(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, [])
  const [tapped, setTapped] = useState<string>()
  // Pins' names show by the pins; names of regions and drawn pieces wait until you zoom in (the map has its own labels).
  const namesOn = showNames
  const areaNamesOn = showNames && zoomedIn
  const here = useWhereWeAre(world, entities, table?.scene?.entityId)
  const drawnRooms = !!exportDrawing?.rooms?.length && exportDrawing.scene === 'battle'
  // a map brought in from a .dd2vtt file has its walls and doors instead (the Room tool takes every door as shut: a room ends at its doors)
  const [fogWalls, fogPortals] = [map.fog?.walls, map.fog?.portals]
  const fileWalls = useMemo(() => fileWallsOf({ walls: fogWalls, portals: fogPortals }), [fogWalls, fogPortals])
  const hasRooms = drawnRooms || ((!map.drawing || !!underlayOf(map)) && fileWalls.length > 0)
  // A pin in a link from the GM (or from a player) is found the same way as the map itself.
  const selectedId = params.get('pin') ? idHere(params.get('pin')!, copyTail(world?.shared)) : null
  const select = (id?: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('pin', id)
        else next.delete('pin')
        next.delete('place')
        return next
      },
      { replace: true },
    )
  // The card beside the map, and the pins' way into it from the keyboard.
  const card = useRef<HTMLElement>(null)
  const pinKeys = usePinKeys({ selectedId, card, onClose: () => select() })
  // Layers: the GM's own list for this map (order, ones that start hidden) and the layers the pins in view are on.
  const ownWorld = isGM && world && !world.shared ? world : undefined
  // This map is the one being shown live to players.
  const shownNow = !!ownWorld && !ownWorld.spread && isLiveMap(ownWorld.showing) && ownWorld.showing?.mapId === map.id
  // Build | Play (11c): on a laptop the GM's toolbar shows one side's tools at a time (src/mapToolbar.tsx).
  // A worldbuilding world has no Play side, and a phone keeps its bar of five, so neither has the switch.
  const sides = isGM && !building && !phone
  const [side, setSide] = useMapSide(worldId, !!world, shownNow)
  const showBuild = !sides || side === 'build'
  const showPlay = !sides || side === 'play'
  // A tool of the other side picked some other way than its button (a page's "Put it on the map" picks
  // Pin, Map settings' "Mark one square"): its side comes up with it, for now only.
  const toolSide = toolSideOf(tool)
  if (sides && toolSide && toolSide !== side) setSide(toolSide, false)
  const layerList = ownWorld?.gmScreen?.mapLayers?.[map.id]
  const layers = useMemo(() => layersOf(allPins, layerList), [allPins, layerList])
  // The pictures laid over the map (src/pictureLayers.ts): the owner's own. Players get one picture with the shown ones painted in.
  const ownPictureLayers = ownWorld?.gmScreen?.pictureLayers
  const pictureList = useMemo(() => picturesOver({ gmScreen: { pages: [], rolls: [], pictureLayers: ownPictureLayers } }, map.id), [ownPictureLayers, map.id])
  // (named layers and pictures are hidden the same way: `hide=` has a picture by its id)
  const hideable = useMemo(() => [...layers, ...pictureList.map((l) => ({ name: pictureKey(l), off: l.off }))], [layers, pictureList])
  const hidden = useMemo(() => hiddenLayers(params, hideable), [params, hideable])
  // One whose slider is being dragged, as solid as the slider says.
  const [trying, setTrying] = useState<{ id: string; solid: number }>()
  // The choice lives in the address, so Back keeps it; picking a pin keeps it too.
  const setHidden = (next: Set<string>) =>
    setParams(
      (prev) => {
        const q = new URLSearchParams(prev)
        q.delete('only')
        // "nothing hidden" has to be said when some layers start hidden
        if (next.size || hideable.some((l) => l.off)) q.set('hide', [...next].join('|'))
        else q.delete('hide')
        return q
      },
      { replace: true },
    )
  const layerNames = useMemo(() => layers.filter((l) => l.name !== NO_LAYER).map((l) => l.name), [layers])
  // One set of layer names for the world: the layers of its other maps are offered here too (the owner's own screen only).
  const ownId = ownWorld?.id
  const worldPins = useLiveQuery(() => (ownId ? db.pins.where({ worldId: ownId }).filter((p) => !p.picture).toArray() : []), [ownId])
  const elsewhere = useMemo(() => (ownWorld && worldPins ? layersElsewhere(worldPins, ownWorld.gmScreen?.mapLayers, map.id) : []), [ownWorld, worldPins, map.id])
  const [showLayers, setShowLayers] = useState(false)
  // Through time: the date the map shows (nothing: today). It lives in the address like the layers do,
  // so Back and a shared link keep it; kept as a date, not a day count, so it reads the same once the
  // world's calendar has loaded.
  const calendar = world?.calendar
  const [at, setAt] = useState<PinWhen | undefined>(() => readAt(params.get('at')))
  const t = at ? startOf(calendar, at) : nowDay(calendar)
  const pickDay = (day: number | undefined) => setAt(day === undefined ? undefined : whenOfDay(calendar, day))
  const atText = at ? atParam(at) : ''
  // (Written a moment later, and only when the date changed: the address as it is when the moment
  // comes is what gets the date, so a pin picked meanwhile isn't dropped by an address from before it.)
  const address = useRef({ params, setParams })
  useEffect(() => {
    address.current = { params, setParams }
  })
  const urlAt = params.get('at') ?? ''
  useEffect(() => {
    const id = setTimeout(() => {
      const now = address.current
      if ((now.params.get('at') ?? '') === atText) return
      now.setParams(
        (prev) => {
          const q = new URLSearchParams(prev)
          if (atText) q.set('at', atText)
          else q.delete('at')
          return q
        },
        { replace: true },
      )
    }, 250)
    return () => clearTimeout(id)
    // (looked at again whenever the address's own date changes, so one that was dropped is put back)
  }, [atText, urlAt])
  // The map's earlier pictures, the land as it was up to a date: all of them for the owner, for a player (and
  // the view as one) the ones the GM has shown, under every rule a pin is under (src/mapPictures.ts).
  const ownAges = ownWorld?.gmScreen?.mapAges?.[map.id]
  const never = useLiveQuery(async () => (isGM ? undefined : neverForPlayers(await db.maps.where({ worldId }).toArray())), [isGM, worldId])
  const ageList = useMemo(() => (isGM ? (ownWorld ? ownPictures(ownAges, stored ?? [], calendar) : []) : picturesOn(stored ?? []).filter((a) => never && !never.has(a.imageId))), [isGM, ownWorld, ownAges, stored, calendar, never])
  const ages = useMemo(() => agesOf(ageList, calendar), [ageList, calendar])
  const agePicture = at ? ageAt(ageList, calendar, t)?.imageId : undefined
  // (a picture over the map can cover a name the map's own picture writes: then every name shows)
  const coveredOver = isGM ? visiblePictures(pictureList, hidden).length > 0 : shownPictures(picturesOver(world, map.id)).length > 0
  // The names the picture writes itself: with Names on, a pin's or a place's name shows unless it is one of them
  // (17e, MAPSBUILD-4). An earlier picture of the map says nothing for certain, so every name shows on one.
  const written = useMemo(() => (agePicture ? () => false : writtenOn({ drawing: exportDrawing, fog: map.fog, height: map.height }, isGM, coveredOver)), [agePicture, exportDrawing, map.fog, map.height, isGM, coveredOver])
  const age = usePicture(agePicture && (isGM ? agePicture : idHere(agePicture, copyTail(world?.shared))))
  // What a player lifts off the map on their own screen, never on an earlier date's picture (src/liftLayer.tsx).
  const lifting = useLifts(map, stored, isGM)
  const lifted = usePicture(lifting.on && !agePicture ? idHere(lifting.on.imageId, copyTail(world?.shared)) : undefined)
  // While Play runs, a pin that moves glides to its next spot.
  const [playing, setPlaying] = useState(false)
  const timed = useMemo(() => allPins.some(hasTime) || ages.length > 0, [allPins, ages])
  const [timeBar, setTimeBar] = useState<boolean>()
  // (on Play the bar doesn't open by itself for a map with dates: Time is on Build, and Show this map (live) is always today)
  const showTime = timeBar ?? ((timed && showBuild) || !!at)
  // What is on the map on that day, each thing where it stood then. A player never gets a spot under the fog.
  const onMap = useMemo(
    () =>
      allPins.flatMap((p) => {
        const q = pinAt(p, calendar, t)
        return q && (isGM || q === p || pinRevealed(fog, q)) ? [q] : []
      }),
    [allPins, calendar, t, isGM, fog],
  )
  // The pin for where the party is: the place itself, or the nearest place it's inside.
  const herePin = here.around.map((id) => onMap.find((p) => p.entityId === id)).find(Boolean)
  // The party marker, when the GM has put one on this map: where the party is, wherever that is.
  const partyPin = partyPinOf(onMap)
  // The pin picked stays in view while it is open, on a hidden layer or off the map at this date (drawn faint).
  const selectedRaw = allPins.find((p) => p.id === selectedId)
  // A token picked: its card opens in the Tokens panel (never the pin editor).
  const selectedToken = tokenPins.find((p) => p.id === selectedId)
  // Where the party stands, for where the map looks as it opens (undefined until the pins are read).
  const partyAt = useMemo(() => {
    if (!stored) return undefined
    const at = partyPin?.position ? [partyPin.position] : partyTokensOf(tokenPins).flatMap((p) => (p.position ? [p.position] : []))
    return at as [number, number][]
  }, [stored, partyPin?.position, tokenPins])
  const selected = selectedRaw ? shapeAt(selectedRaw, calendar, t) : undefined
  const away = !!selectedRaw && !existsAt(selectedRaw, calendar, t)
  // (a player's map that is dark from edge to edge says so, src/seenGround.ts; the fog's own picture counts, not the map under it)
  const allDark = useAllDark(!isGM && !!stored && !stored.length, url, NO_PATCHES, [map.height, map.width])
  const pins = useMemo(() => {
    const seen = hidden.size ? onMap.filter((p) => !hidden.has(layerOf(p)) || p.id === selectedId) : onMap
    return selected && !seen.some((p) => p.id === selected.id) ? [...seen, selected] : seen
  }, [onMap, hidden, selectedId, selected])
  const timeRangeNow = useMemo(
    () =>
      timeRange(
        allPins,
        calendar,
        at ? [startOf(calendar, at)] : [],
        isGM ? undefined : nowDay(calendar),
        ages.map((a) => a.last + 1),
      ),
    [allPins, calendar, at, isGM, ages],
  )
  const timeChanges = useMemo(
    () =>
      showTime
        ? withAges(
            changeList(allPins, calendar, (p) => p.label || (p.entityId ? entities.find((e) => e.id === p.entityId)?.name : undefined) || 'A pin'),
            ageList,
            calendar,
          ).filter((x) => !timeRangeNow || x.t <= timeRangeNow.hi)
        : [],
    [showTime, allPins, calendar, entities, timeRangeNow, ageList],
  )
  const timeEvents = useMemo(() => (showTime ? eventsOnBar(entities, calendar, timeRangeNow) : []), [showTime, entities, calendar, timeRangeNow])
  // GM: a pin opens on its page peek first; the editor is a tap further ("Edit pin"), except for a pin just made.
  const [editingPin, setEditingPin] = useState<string>()
  /** The pin “What is here?” is asking about: one just put down, or one whose editor asked for it. */
  const [asking, setAsking] = useState<string>()
  // the pin just put down that "What is here?" opened for (× takes it off again); not one opened from its editor
  const [askingNew, setAskingNew] = useState<string>()
  const asked = asking ? allPins.find((p) => p.id === asking) : undefined
  // The kind of line drawn last is the kind the next one starts as.
  const [lineKind, setLineKind] = useState<LineKind>('road')
  // A bend of a line put down by a pin goes onto the pin (within a fingertip of it, at the zoom of the moment).
  const [joins, setJoins] = useState(joinsToPins)
  const setJoining = (on: boolean) => {
    setJoins(on)
    setJoinsToPins(on)
  }
  const leaflet = useRef<L.Map | null>(null)
  const joined = (pos: [number, number], but?: string): [number, number] => {
    if (!joins || !leaflet.current) return pos
    // (only pins showing now: not one on a layer that is hidden)
    const spots = pins.flatMap((p) => (p.id !== but && p.kind !== 'line' && !isRealm(p) && (p.position || p.pieceId) ? [pinSpot(p)!] : [])).filter(Boolean)
    return snapTo(pos, spots, 16 / 2 ** leaflet.current.getZoom())
  }
  // Reshaping a line or region: its bends show as dots to drag; `before` is what "Put it back" restores.
  const [reshape, setReshape] = useState<{ id: string; before: [number, number][]; stage: number }>()
  // (sliding the time bar onto another of its shapes ends the reshaping: "Put it back" belongs to the shape it began on)
  const reshaping = reshape && selected?.id === reshape.id && editingPin === reshape.id && stageAt(selected, calendar, t) === reshape.stage ? reshape : undefined
  /** Its new bends, on the pin as it is saved: written from the pin as drawn, a “GM only” just ticked on one of its changes would be lost. */
  const reshapeTo = (id: string, to: [number, number][] | ((saved: [number, number][]) => [number, number][])) =>
    db.pins
      .where('id')
      .equals(id)
      .modify((p) => void Object.assign(p, movePatch(p, calendar, t, { points: typeof to === 'function' ? to(shapeAt(p, calendar, t).points ?? []) : to })))
  // "Pin on a map…" from a page: the next click on the map places a pin for that page.
  const placing = isGM ? entities.find((e) => e.id === params.get('place')) : undefined
  // The Pin tool's “Number rooms” (17c): click after click puts down the next number of the key.
  const [numbering, setNumbering] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const numbered = !!map.numbers
  const keyEntries = useMemo(() => (numbered ? mapKey(onMap, entities, map.height, isGM) : []), [numbered, onMap, entities, map.height, isGM])
  // The key as players get it, for the players' copy of the exported picture: only pins they can see (uncovered, on a fogged
  // map), named and described from pages they can read, with GM-only passages out of a pin's note. Never the GM's own entries.
  const playersKey = useMemo(
    () =>
      numbered && isGM
        ? mapKey(
            allPins
              .filter((p) => p.visibility === 'players' && pinRevealed(fog, p))
              .flatMap((p) => {
                const theirs = playersPin(p, calendar)
                const q = theirs && pinAt(theirs, calendar, t)
                return q && (q === p || pinRevealed(fog, q)) ? [q] : []
              }),
            entities.filter((e) => e.visibility === 'players' && !e.template),
            map.height,
            false,
          )
        : [],
    [numbered, isGM, allPins, fog, calendar, t, entities, map.height],
  )
  // Numbers on: pins added since (here or as linked pieces in the builder) get the next numbers.
  useEffect(() => {
    if (isGM && numbered && allPins.some((p) => !p.number && p.kind !== 'line')) void numberPins(map.id, map.height)
  }, [isGM, numbered, allPins, map.id, map.height])
  const frame = useFrameContext()
  const inHand = useLiveQuery(async () => (isGM && frame?.inHandId ? ((await db.sessions.get(frame.inHandId)) ?? null) : null), [isGM, frame?.inHandId])
  const { ask, dialog: sceneDialog } = useReview()
  const byId = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities])
  // The fight on the map: the GM's, from the fight in the session in hand (the live session's when
  // the GM is live, else the session in hand's); a player's, from the turn order the GM's app sends.
  const liveId = useLiveSession(worldId)
  const fightSession = useLiveQuery(async () => (isGM && (liveId ?? frame?.inHandId) ? ((await db.sessions.get((liveId ?? frame?.inHandId)!)) ?? null) : null), [isGM, liveId, frame?.inHandId])
  const fight = isGM && !world?.shared && fightSession?.worldId === worldId ? fightSession.lectern?.combat : undefined
  const system = useGameSystem(world, fightSession?.campaignId)
  const foesFirst = !!(fight && fightRule(fight, system).foesWinTies)
  const fightOrder = useMemo(() => (fight ? initiativeOrder(fight.combatants, foesFirst) : []), [fight, foesFirst])
  const editFight = fight && fightSession ? editLectern(fightSession.id) : undefined
  // Tokens: what the next click puts down, and the device's "New tokens start hidden".
  const [armed, setArmed] = useState<Armed>()
  const [startHidden, setStartHiddenNow] = useState(tokensStartHidden)
  const setStartHidden = (on: boolean) => {
    setStartHiddenNow(on)
    setTokensStartHidden(on)
  }
  const tokensOn = tool === 'tokens' && !!ownWorld && !building
  // The layers are lit only while their panel is the one beside the map (the settings, a token's card, a pin
  // or What players see take the panel before them); pressed while another has it, they come back to it.
  const layersShown = showLayers && !!ownWorld && !(isGM && (showSettings || tokensOn || !!selectedToken || seeOpen)) && !selected
  const toggleLayers = () => {
    if (layersShown) return setShowLayers(false)
    setShowLayers(true)
    setShowSettings(false)
    setSeeOpen(false)
    if (tokensOn) setTool('select')
    if (selectedId) select()
  }
  // Doors (src/mapDoors.ts): the owner or a co-GM opens and shuts them with a click on their badges,
  // never in a worldbuilding world, while Select, Tokens, the fog or the light is in hand.
  const doorsHere = !!ownWorld && !building
  const doorList = useMemo(() => (doorsHere ? doorsOf(map) : []), [doorsHere, map])
  const doorsOn = doorList.length > 0 && (tool === 'select' || tool === 'tokens' || tool === 'light' || tool.startsWith('fog'))
  const party = useMemo(() => (ownWorld && !building ? partyOf(entities, (fightSession ?? inHand)?.campaignId, { activeOnly: true }) : []), [ownWorld, building, entities, fightSession, inHand])
  const tokenPlace = (): TokenPlace => ({
    map,
    onMap: tokenPins,
    fighters: fight?.combatants ?? [],
    hideNames: !!fightSession?.lectern?.share?.hideNames,
    startHidden,
  })
  const placeArmed = async (pos: [number, number]) => {
    if (!armed) return select()
    const cx = tokenPlace()
    if (armed.kind === 'party') {
      setArmed(undefined)
      // (from “Nobody to look through”: back to What players see)
      if (armed.back) setTool('select')
      const { count, undo } = await placePartyTokens(cx, pos, party)
      if (count) toast(count === 1 ? 'One character is on the map.' : `The party is on the map: ${count} characters.`, undo)
      return
    }
    if (armed.kind === 'fighter') {
      const c = fight?.combatants.find((x) => x.id === armed.id)
      if (!c) return setArmed(undefined)
      await sightWrite(map.id, () => placeToken(cx, pos, { side: sideOf(c.side), name: c.name, page: c.entityId ? byId.get(c.entityId) : undefined, entityId: c.entityId, fighter: c.id }), [db.campaigns])
      // On to the next combatant not on this map yet, so a whole fight goes down tap after tap.
      const i = fightOrder.findIndex((x) => x.id === c.id)
      const placed = new Set([c.id])
      const next = [...fightOrder.slice(i + 1), ...fightOrder.slice(0, i)].find((x) => !x.defeated && !placed.has(x.id) && !tokenFor(x, tokenPins, fightOrder))
      setArmed(next ? { kind: 'fighter', id: next.id } : undefined)
      return
    }
    setArmed(undefined)
    const page = armed.kind === 'page' ? byId.get(armed.id) : undefined
    if (armed.kind === 'page' && !page) return
    const name = page?.name ?? (armed.kind === 'quick' ? armed.name : 'Token')
    // (a new foe, or one moved here, that no character sees on a Party's view map is out of sight from the start)
    const r = await sightWrite(map.id, () => placeToken(cx, pos, { side: page?.type === 'pc' ? 'pc' : armed.side, name, page }), [db.campaigns])
    const hidden = !r.moved && (await db.pins.get(r.id))?.visibility === 'gm'
    toast(r.moved ? `“${name}” moved.` : `“${name}” is on the map${hidden ? ', hidden from players' : ''}.`, () => sightWrite(map.id, r.undo))
  }
  // The fight players are told about (the live session's, with the Lectern sharing and the curtain up):
  // what the token card says players see of a foe's health.
  const seenFight = isGM && liveId && fightSession?.id === liveId ? fightPlayersSee(fightSession, world ?? undefined) : undefined
  // Who may move tokens, for "Let … move this" on a token's card: the world's players and who plays whom,
  // as the cloud says. Asked only while the Tokens panel or a token's card is open, not on every map.
  const askOwners = !!ownWorld?.cloud?.enabled && (tokensOn || !!selectedToken)
  const { owners, people } = useCharacterOwners(askOwners ? ownWorld : undefined)
  const whoPlaysKey = JSON.stringify([...playersOf([...owners].map(([entityId, o]) => ({ entityId, userId: o.userId, pending: o.pending })))].sort())
  const whoPlays = useMemo(() => new Map<string, string[]>(JSON.parse(whoPlaysKey)), [whoPlaysKey])
  // The party on this map: its marker (as stored), or the player characters' own tokens; the GM turns one into the other.
  const partyMarker = partyPinOf(allPins)
  const setPartyWay = async (way: 'marker' | 'tokens') => {
    if (way === 'tokens' && partyMarker) {
      const r = await markerToTokens(tokenPlace(), partyMarker, party)
      if (r) toast(r.count ? `Everyone is on their own token now: ${r.count === 1 ? 'one character' : `${r.count} characters`} put down where the marker was.` : 'Everyone is on their own token now.', r.undo)
    } else if (way === 'marker') {
      const undo = await tokensToMarker(map, partyTokensOf(tokenPins))
      if (undo) toast('The party is one marker now, where their tokens stood.', undo)
    }
  }
  // The Party tool. With the characters' own tokens on the map and no marker yet, a flag put down beside
  // them would leave both there and the Tokens panel's “One marker | Their own tokens” untrue, so it
  // offers to swap the tokens for one marker (the panel's own switch, whose note has its one Undo). It
  // asks: a tool's button that took every character's token off the players' phones would be a surprise.
  const pickParty = async () => {
    if (tool === 'party') return setTool('select')
    if (!partyMarker && partyTokensOf(tokenPins).length) {
      const ok = await sure({
        title: 'Swap the party’s tokens for one marker?',
        note: 'The party is on this map as their own tokens. The Party tool moves one marker for everyone, so the tokens come off the map and one marker goes where they stood. Undo puts the tokens back.',
        confirm: 'Swap for one marker',
      })
      if (ok) void setPartyWay('marker')
      return
    }
    setTool('party')
  }
  // Once, as the GM opens a map: combatants standing on it the old way (before tokens) become tokens.
  const converting = useRef(false)
  const oldSpots = isGM && ownWorld && stored !== undefined && !!fight?.combatants.some((c) => c.spot?.mapId === map.id)
  useEffect(() => {
    if (!oldSpots || !fightSession || converting.current) return
    converting.current = true
    void sightWrite(map.id, () => convertSpots({ ...tokenPlace(), started: !!fight?.activeId }, fightSession), [db.sessions, db.campaigns]).finally(() => {
      converting.current = false
    })
    // (only when there is something to turn into tokens)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oldSpots])
  // How far each token has gone this turn, as the GM's own drags here count it (in memory only: a
  // phone counts its own). Only in a token's own turn in the fight on this map; a new turn starts again.
  const [tally, setTally] = useState<TurnTally>(NO_TALLY)
  const fightTurn = isGM ? turnKey({ round: fight?.round, turn: fight?.activeId }) : undefined
  // How each token is drawn here: the GM sees the real name, a dashed ring for one players can't see,
  // and the ring of the fight in hand; a player sees what the token is called for them, and the live turn.
  const tokens = tokenPins.map((p) => {
    const c = fight ? fighterOf(p, fight.combatants) : undefined
    const page = p.entityId ? byId.get(p.entityId) : undefined
    const itsTurn = !!c && c.id === fight?.activeId
    return tokenView(p, {
      name: isGM ? realName(p, byId, fight?.combatants) : p.label,
      // (for the warning past its speed while it's dragged: the page as this viewer has it)
      speed: speedOf(page, !isGM) ?? DEFAULT_SPEED,
      before: itsTurn ? feetThisTurn(tally, fightTurn, p.id) : undefined,
      // (only a page this viewer has: a player's own copy, or the pages a preview shows; and for anyone
      // but the GM never the page of a token in disguise, whose "Players see" name isn't the page's)
      pageId: p.entityId && byId.has(p.entityId) && (isGM || sideOf(p.token?.side) === 'pc' || namedForPage(p.label, page?.name)) ? p.entityId : undefined,
      hidden: isGM && p.visibility === 'gm',
      outOfSight: isGM && outOfSight(map, p),
      // (the GM sees a foe's health word as players see it, in the fight they are told about)
      health: isGM && p.visibility !== 'gm' ? liveHealth(p, seenFight?.combatants, false).health : undefined,
      active: fight ? !!c && c.id === fight.activeId : isTurnOf(p, table?.combat),
      down: !!c?.defeated,
    })
  })
  // Where tokens stand on this map, how big they are, and how a drag is counted.
  const ground = useMemo(() => tokenGround(map), [map])
  // Lines drawn and rulers on this map while it is the one shown to players (src/tableMarks.ts): the live
  // table keeps them, never the map. Players' are hidden while "Players can draw" is off; the GM's own never.
  const noDraw = !!ownWorld?.gmScreen?.tokenRules?.noDraw
  // (only the drawings layer and the Draw bar's buttons hear the drawings themselves: StoreDrawings, useLineCounts)
  const drawn = useMemo<DrawnOn | undefined>(() => {
    if (!shownNow) return undefined
    // (a player's colour: the character they play on this map)
    const tokens: MarkToken[] = tokenPins.map((p) => ({ side: p.token?.side, color: p.color, label: p.label, entityId: p.entityId }))
    return { source: marks, mapId: gmMapId, noDraw, tokens, words: (points: readonly MarkPoint[]) => rulerWords(map, points) }
  }, [shownNow, tokenPins, marks, gmMapId, noDraw, map])
  // The GM's Draw tool (only on the map being shown): a pen, a way, and a drag that draws in gold. A GM's
  // marks go by their own user id, so two GMs drawing at once each keep their own (Undo, Wipe mine, ruler).
  const [pen, setPen] = useState<Pen>('pointer')
  const [drawWay, setDrawWay] = useState<DrawWay>('free')
  const gmUid = useAuthSession().user?.id
  const asGM = useMemo<MarkBy>(() => markBy({ gm: true, uid: gmUid }), [gmUid])
  const drawPlace: DrawPlace = { key: shownNow ? marks : undefined, by: asGM, mapId: gmMapId, size: [map.height, map.width] }
  const strokeDrag = useStrokeDrag(drawPlace, pen, drawWay)
  // The GM's ruler on the map being shown goes to everyone looking at it, unless "Everyone sees it" is
  // off here (then it stays on this screen alone, as it always did): said again every few seconds while
  // it is up, and taken away when it is cleared or the Ruler is left.
  const [rulerShare, setRulerShare] = useState(rulerShared)
  const sharingRuler = shownNow && rulerShare && tool === 'measure' && measure.length >= 2
  const rulerNow = useRef<MarkPoint[]>(measure)
  const sayRuler = useCallback(() => {
    // (never thinned, so every screen says the same distance: past 60 clicks the first 59 and the last, rulerPoints)
    const points = insidePicture(rulerNow.current, [map.height, map.width])
    if (points.length >= 2) void sendRuler(marks, asGM, { mapId: gmMapId, points })
  }, [map.height, map.width, marks, asGM, gmMapId])
  useEffect(() => {
    rulerNow.current = measure
    if (sharingRuler) sayRuler()
  }, [measure, sharingRuler, sayRuler])
  useEffect(() => {
    if (!sharingRuler) return
    const again = setInterval(sayRuler, RULER_AGAIN)
    return () => {
      clearInterval(again)
      void sendRuler(marks, asGM, 'off')
    }
  }, [sharingRuler, sayRuler, marks, asGM])
  // A token of the GM's put down at a spot, by a drag, by Move or by the arrow keys: one road for all three.
  const moveTokenHere = (id: string, at: [number, number], via: [number, number][]) => {
      const p = tokenPins.find((x) => x.id === id)
      const move = newId()
      // In its own turn in the fight, the move counts toward its speed for the rest of the turn (the chip adds it up).
      if (p?.position && fightTurn && fight && fighterOf(p, fight.combatants)?.id === fight.activeId) {
        const feet = feetOf(ground, [p.position, ...via, at], p.token?.size)
        setTally((t) => tallyMove(t, fightTurn, { id: move, pin: id, feet }))
      }
      // (on a Party's view map a foe no character sees there goes out of sight in the same write)
      const from = p?.position
      void sightWrite(map.id, () => db.pins.update(id, tokenPatch(p ?? {}, { position: at }))).then(() => {
        if (!from || sameSpot(from, at, 1e-6)) return
        toast(`“${realName(p, byId, fightOrder)}” moved.`, async () => {
          setTally((t) => untallyMove(t, move))
          // Back by the same kind of write; one moved again since (by its player, or from another screen) stays where it is now.
          const now = await db.pins.get(id)
          if (now?.token && now.mapId === map.id && now.position && sameSpot(now.position, at, 1e-6)) await moveToken(map.id, now, from)
        })
      })
    }
  // A pin put down elsewhere. (With the time bar on a date, it moves in the stage showing then: its other spots stay;
  // the pin is read again first, so a move added a moment ago, or on another device, is the one that moves.)
  const movePinHere = (p: Pin, at: [number, number]) =>
    db.transaction('rw', db.pins, async () => {
      const now = (await db.pins.get(p.id)) ?? p
      await db.pins.update(p.id, movePatch(now, calendar, t, { position: at }))
    })
  // Moving without a drag (src/mapMove.tsx): Move on a card, or the arrow keys with a pin or token picked.
  const carry = useCarry({
    ground,
    size: [map.height, map.width],
    put: (thing, at, via) => {
      if (thing.token) return moveTokenHere(thing.id, at, via)
      const p = allPins.find((x) => x.id === thing.id)
      if (!p) return
      if (p.party) return void putParty(map, at).then((undo) => toast('The party marker moved.', undo))
      void movePinHere(p, at).then(() =>
        toast(`“${thing.name}” moved.`, async () => {
          const now = await db.pins.get(p.id)
          if (now && now.mapId === map.id) await movePinHere(now, thing.from)
        }),
      )
    },
  })
  const canCarry = isGM && (tool === 'select' || tool === 'tokens') && !reshaping
  const movable = (id: string | undefined | null): Movable | undefined => {
    if (!canCarry || !id) return undefined
    const token = tokens.find((x) => x.id === id)
    if (token) return { id, name: token.name, at: token.at, token: { size: token.size, speed: token.speed, before: token.before, whose: 'its' } }
    const p = pins.find((x) => x.id === id)
    if (!p?.position || p.points || tool !== 'select') return undefined
    return { id, name: p.party ? PARTY_LABEL : p.label || (p.entityId ? byId.get(p.entityId)?.name : undefined) || 'Pin', at: p.position }
  }
  const pickedToMove = movable(selectedId)
  const moveIt = pickedToMove && <MoveButton onClick={() => carry.begin(pickedToMove)} />
  // Another tool taken up, or the thing itself gone (another device, the bin): nothing is being carried any more.
  const carriedId = carry.carried?.id
  const carryGone = !!carriedId && (!canCarry || !everyPin.some((p) => p.id === carriedId))
  const letGoOf = carry.cancel
  useEffect(() => {
    if (carryGone) letGoOf()
  }, [carryGone, letGoOf])
  const bounds = useMemo(() => L.latLngBounds([0, 0], [map.height, map.width]), [map.height, map.width])
  // Where each realm's name is written: its middle, or the nearest clear spot when a pin and its name are there.
  // (17h: clear of the picture's own names and of “The party is here” too, and not at all when the picture writes the realm's name itself)
  const hereId = herePin?.id
  const realmSpots = useMemo(() => {
    const nameOf = (p: Pin) => p.label || (p.entityId ? byId.get(p.entityId)?.name : '') || ''
    const others = [
      ...pins.flatMap((p) => (p.position ? [{ at: p.position, name: `${p.id === hereId ? 'The party is here · ' : ''}${nameOf(p) || 'Pin'}` }] : [])),
      ...(coveredOver ? [] : paintedSpots(exportDrawing, map.height, isGM)),
    ]
    const unit = fitUnit(map.width, map.height)
    return new Map(pins.flatMap((p) => (isRealm(p) && p.points && !written(nameOf(p), true) ? [[p.id, realmNameSpot(p.points, nameOf(p) || 'Realm', others, unit, p.straight)] as const] : [])))
  }, [pins, byId, map.width, map.height, hereId, exportDrawing, isGM, written, coveredOver])
  // A linked piece's name shows with Names on only when it is the one piece of that name here (nine wards
  // linked to one page wait for the zoom, like regions) and the picture doesn't write it (17e).
  const pieceNames = useMemo(() => {
    const n = new Map<string, number>()
    for (const p of pins) {
      if (!p.pieceId) continue
      const k = nameKey(p.label || (p.entityId ? byId.get(p.entityId)?.name : '') || '')
      n.set(k, (n.get(k) ?? 0) + 1)
    }
    return n
  }, [pins, byId])

  useEffect(() => {
    if (!isGM) setTool((t) => (t === 'measure' || t === 'ping' || t === 'shape' ? t : 'select'))
  }, [isGM])
  const placingId = placing?.id
  useEffect(() => {
    if (placingId) setTool('pin')
  }, [placingId])

  // In Party's view, what the party sees on a map open here is worked out here (src/partySightHost.tsx).
  useMapOpenHere(map.id)

  // Keep the players' fogged picture up to date, a moment after the GM stops changing the fog.
  // Leaving the map (or switching to the player view) before then still updates it.
  const fogShapes = fog?.shapes
  const fogPending = useRef<string>(undefined)
  const flushFog = () => {
    const id = fogPending.current
    fogPending.current = undefined
    if (id) renderPlayerFog(id).catch(() => {})
  }
  // the party carries a light: where its marker is (and whether players see it) is part of the picture too
  const partyLight = fog?.light?.party ? `${partyPin?.position ?? ''}|${partyPin?.visibility ?? ''}` : ''
  // ...and so is each light a token carries: where its carrier stands, while players get it (carriedLights)
  const carriedLight = fog?.light && carriedOf(fog.light).size ? JSON.stringify(carriedLights(map, fog.light, tokenPins)) : ''
  useEffect(() => {
    if (!isGM || !fog) return flushFog()
    fogPending.current = map.id
    const t = setTimeout(flushFog, 1500)
    return () => clearTimeout(t)
  }, [isGM, fog, fogShapes, map.id, map.imageId, map.playerImageId, partyLight, carriedLight])
  useEffect(() => () => flushFog(), [])

  // several shapes made in one go (a room, a dragged trail) share an id prefix, so one Undo takes them all back
  // (src/fogAt.ts, which the master screen's GM corner uses too; this device keeps the map live from now on)
  const addFogShapes = (shapes: ReturnType<typeof rectShape>[]) => addFogShapesTo(map.id, shapes)
  const fogRadius = Math.max(map.width, map.height) * fogSize
  // a drag with the circle tool uncovers a trail of circles; the click that ends it adds nothing more
  const strokeEnded = useRef(0)
  const fogStroke = (centres: [number, number][]) => {
    strokeEnded.current = Date.now()
    void addFogShapes(centres.map((c) => circleShape(c, fogRadius, fogMode)))
  }
  const addFog = (shape: ReturnType<typeof rectShape>) => addFogShapes([shape])
  // Room tool: the room's floor (stopping at walls and doors) becomes fog shapes like any other
  const fogRoom = async (pos: [number, number]) => {
    setRoomNote('')
    const found = await roomShapesAt(map, pos, fogMode, { drawing: exportDrawing, drawn: drawnRooms, fileWalls, any: hasRooms })
    if (found === 'no-rooms') return
    if (found === 'open') setRoomNote(forDevice('The walls don’t close that spot in. Click inside a room, or use Shape.'))
    else if (found === 'none') setRoomNote(forDevice('That isn’t inside a room. Click on a room’s floor.'))
    else if (found === 'secret') setRoomNote('That’s a secret room the players haven’t found yet. Mark its door as found first.')
    else await addFogShapes(found)
  }
  const fogClick = (pos: [number, number]) => {
    if (tool === 'fog-room') fogRoom(pos)
    else if (tool === 'fog-circle') {
      if (Date.now() - strokeEnded.current > 400) addFog(circleShape(pos, fogRadius, fogMode))
    }
    else if (tool === 'fog-rect') {
      if (!fogCorner) return setFogCorner(pos)
      addFog(rectShape(fogCorner, pos, fogMode))
      setFogCorner(undefined)
    } else if (tool === 'fog-shape') setDraft((d) => [...d, pos])
  }
  const finishFogShape = async () => {
    if (draft.length < 3) return
    const points = draft
    await addFog({ ...rectShape([0, 0], [0, 0], fogMode), points })
    setDraft([])
    // The same outline can be kept as a region pin, so it can be named, noted and uncovered again later.
    toast(
      fogMode === 'reveal' ? 'That shape is uncovered.' : 'That shape is covered.',
      async () => {
        const id = newId()
        await db.pins.add({ id, worldId, mapId: map.id, label: 'New region', kind: 'region', points, color: COLORS[2], visibility: 'gm', note: '' })
        setTool('select')
        setEditingPin(id)
        select(id)
      },
      'Keep as a region',
    )
  }

  // What a key means right now (MAPSBUILD-22): Escape puts down the tool in hand, or with nothing in hand
  // closes the card of a pin or token; Enter ends the region or line being drawn.
  const keysNow = useRef<{ inHand: boolean; close?: () => void; finish?: () => void }>({ inHand: false })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { inHand, close, finish } = keysNow.current
      const at = e.target instanceof Element ? e.target : undefined
      if (e.key === 'Enter') {
        // (a press on something with an Enter of its own, a button, a pin or a box being typed in, stays its own)
        if (!finish || e.repeat || e.defaultPrevented || at?.closest('button, a, summary, input, textarea, select, [role="button"], [contenteditable="true"], [role="dialog"]')) return
        e.preventDefault()
        return finish()
      }
      if (e.key === 'Escape') {
        if (!inHand && close && !e.defaultPrevented && !at?.closest('input, textarea, select, [contenteditable="true"], [aria-expanded="true"]') && !document.querySelector('[role="dialog"], dialog[open]')) close()
        setArmed(undefined)
        setDraft([])
        setMeasure([])
        setTrip([])
        setFogCorner(undefined)
        setGridCorner(undefined)
        setShapeStart(undefined)
        setTool('select')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const addPin = async (pos: [number, number]) => {
    // a pin belongs on the picture, never in the dark margin round it
    if (pos[0] < 0 || pos[1] < 0 || pos[0] > map.height || pos[1] > map.width) {
      toast(forDevice('A pin goes on the map itself: click inside the picture.'))
      return
    }
    // Number rooms (17c): the next number goes down and the Pin tool stays for the next click
    if (numbering && !placing) {
      const { n, undo } = await putRoomNumber(map, worldId, pos)
      toast(`Room ${n} is on the map${map.numbers ? '' : ', and the map is numbered with a key'} (${building ? 'Private' : 'GM only'} for now).`, undo)
      return
    }
    const id = newId()
    await db.pins.add({ id, worldId, mapId: map.id, label: placing?.name ?? 'New pin', kind: 'point', position: pos, color: COLORS[0], visibility: 'gm', note: '', ...(placing ? { entityId: placing.id } : {}) })
    setTool('select')
    if (placing) toast(`“${placing.name}” is on the map (${building ? 'Private' : 'GM only'} for now).`, () => db.pins.delete(id))
    // "What is here?" comes first (unless it was told not to ask); the editor follows it
    else if (askOnPlace()) {
      setAsking(id)
      setAskingNew(id)
    }
    else setEditingPin(id)
    select(id)
  }
  // The Hexes tool: a tap picks the hex (and uncovers it, when the GM asked for that).
  const hexClick = (pos: [number, number]) => {
    if (!hx) return
    const got = hexOfPoint(hx, map.height, pos)
    setHexPicked(got?.id)
    if (got && uncoverOnTap && fog && !hexSeen(fog, hx, got.hex, map.height)) {
      void fogHexes(map, hx, [got.hex], 'reveal').then((undo) => toast(`Hex ${got.id} is uncovered.`, undo))
    }
  }
  const placeParty = async (pos: [number, number]) => {
    const undo = await putParty(map, pos)
    setTool('select')
    toast(partyPin ? 'The party marker moved.' : `The party is on the map${map.visibility === 'players' ? ', where players see it' : ''}.`, undo)
  }
  const finishRegion = async () => {
    if (draft.length < 3) return
    const id = newId()
    await db.pins.add({ id, worldId, mapId: map.id, label: 'New region', kind: 'region', points: draft, color: COLORS[2], visibility: 'gm', note: '' })
    setDraft([])
    setTool('select')
    // "What is this?" comes first here too (unless it was told not to ask); the editor follows it
    if (askOnPlace()) setAsking(id)
    else setEditingPin(id)
    select(id)
  }

  const finishLine = async () => {
    if (draft.length < 2) return
    const id = newId()
    const look = lineLook(lineKind)
    await db.pins.add({ id, worldId, mapId: map.id, label: `New ${look.noun}`, kind: 'line', line: look.kind, points: draft, color: look.colour, visibility: 'gm', note: '', category: look.layer })
    setDraft([])
    setTool('select')
    if (askOnPlace()) setAsking(id)
    else setEditingPin(id)
    select(id)
  }

  useEffect(() => {
    keysNow.current = {
      inHand: tool !== 'select' || !!carry.carried,
      close: selectedId ? () => select() : undefined,
      finish: tool === 'region' && draft.length >= 3 ? () => void finishRegion() : tool === 'line' && draft.length >= 2 ? () => void finishLine() : tool === 'fog-shape' && draft.length >= 3 ? () => void finishFogShape() : undefined,
    }
  })
  // Another tool taken up closes a pin's card: it would lie over the very ground to be drawn on (on a phone, a
  // second sheet). A token's card is the Tokens tool's own, and stays with it.
  const cardIn = selectedToken ? tool === 'select' || tool === 'tokens' : tool === 'select'
  const cardWas = useRef(cardIn)
  useEffect(() => {
    const put = cardWas.current && !cardIn && !!selectedId && !placing
    cardWas.current = cardIn
    if (put) select()
    // (only as the tool changes: a pin opened from the Hexes tool or a list keeps its card)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardIn])

  // Map settings › Squares › Mark one square: two opposite corners of one square on the picture.
  const [gridCorner, setGridCorner] = useState<[number, number]>()
  const markSquare = (pos: [number, number]) => {
    if (!gridCorner) return setGridCorner(pos)
    setGridCorner(undefined)
    const [ax, ay] = toPicture(gridCorner, map.height)
    const [bx, by] = toPicture(pos, map.height)
    const [w, h] = [Math.abs(bx - ax), Math.abs(by - ay)]
    // a slip of the mouse (or a long thin box) isn't a square
    if (w < 4 || h < 4 || Math.max(w, h) > 2 * Math.min(w, h)) return toast(forDevice('That wasn’t one square: click one corner of a square, then the corner across from it.'))
    const size = (w + h) / 2
    const wrap = (n: number) => Math.round((((n % size) + size) % size) * 10) / 10
    const was = map.grid
    void db.maps.update(map.id, { grid: { lines: false, ...map.grid, size, x: wrap(Math.min(ax, bx)), y: wrap(Math.min(ay, by)) } })
    setTool('select')
    toast(`Squares lined up: about ${Math.round(map.width / size)} across.`, () => db.maps.update(map.id, { grid: was }))
  }

  // A trip starts where the party is (its pin), when the map has it.
  const startTrip = () => {
    if (partyPin?.position) {
      setTrip([{ at: partyPin.position }])
      setTool('trip')
      return
    }
    const at = herePin ? pinSpot(herePin) : undefined
    setTrip(at && here.place ? [{ at, name: herePin!.label || here.place.name, entityId: herePin!.entityId }] : [])
    setTool('trip')
  }

  const timeToggle = (
    <button type="button" className={`time-toggle ${showTime ? 'on' : ''}`} aria-pressed={showTime} onClick={() => setTimeBar(!showTime)} title="The map through time: a bar under the map picks a date, and the map shows what was there then">
      <Ico as={FilmStrip} /> Time
    </button>
  )
  // ---------- On a phone: every tool as a tile, five of them on a bar along the foot of the map ----------
  // (each does what its button in the laptop's toolbar does; a phone shows one tool's options at a time)
  const alone = (run: () => void) => () => {
    setSeeOpen(false)
    run()
  }
  // What players see opens and closes as the Fog and Light buttons did: the tool in hand goes back to Select.
  // It is showing unless something sits over it beside the map (the settings, the Tokens list, a pin or a
  // token's card: closing that brings it back); opening it puts those away, and the layers and the key.
  const seeShown = isGM && seeOpen && !showSettings && !tokensOn && !selectedToken && !selected
  const toggleSee = (open = !seeShown) => {
    setSeeOpen(open)
    setTool('select')
    setDraft([])
    setArmed(undefined)
    setPickedLight(undefined)
    if (!open) return
    setShowSettings(false)
    setShowLayers(false)
    setShowKey(false)
    if (selectedId) select()
  }
  const seeWord = building ? 'What readers see' : 'What players see'
  // (said when pointed at: the fog, how it lifts and the light as they are now)
  const seeTitle = [fog ? 'Fog on' : 'Fog off', fog && !building && uncoveringOf(map) !== 'hand' ? (uncoveringOf(map) === 'own' ? 'Each their own' : 'Party’s view') : '', lit(map.fog) ? map.fog.light.level : ''].filter(Boolean).join(' · ')
  // Build | Play: a tool of the side going away is put down, its bar with it; Select, the fog's tools, the
  // light and What players see stay. Going to Play also closes the map's settings, layers and Time
  // (with the map back on today, as Show this map (live) always is).
  const pickSide = (next: MapSide) => {
    setSide(next)
    if (toolSideOf(tool) && toolSideOf(tool) !== next) {
      setTool('select')
      setDraft([])
      setMeasure([])
      setTrip([])
      setArmed(undefined)
      setShapeStart(undefined)
      setGridCorner(undefined)
    }
    if (next !== 'play') return
    setShowSettings(false)
    setShowLayers(false)
    if (showTime) {
      setTimeBar(false)
      pickDay(undefined)
    }
  }
  const toggleTool = (t: Tool) => setTool(tool === t ? 'select' : t)
  const phoneTools: MapTool[] = phone
    ? [
        { id: 'measure', group: 'table', label: 'Ruler', icon: <Ico as={Ruler} />, on: tool === 'measure', run: alone(() => { setMeasure([]); toggleTool('measure') }) },
        ...(isGM && !world?.shared ? [{ id: 'trip', group: 'table', label: 'Trip', icon: <Ico as={Path} />, on: tool === 'trip', run: alone(() => (tool === 'trip' ? setTool('select') : startTrip())) } as MapTool] : []),
        ...(cloudId ? [{ id: 'ping', group: 'table', label: 'Ping', icon: <Ico as={Crosshair} />, on: tool === 'ping', run: alone(() => toggleTool('ping')) } as MapTool] : []),
        ...(ownWorld && !building ? [{ id: 'draw', group: 'table', label: 'Draw', icon: <Ico as={PencilLine} />, on: tool === 'draw', run: alone(() => toggleTool('draw')) } as MapTool] : []),
        ...(ownWorld && !building ? [{ id: 'tokens', group: 'table', label: 'Tokens', icon: <Ico as={UserCircle} />, on: tool === 'tokens', run: alone(() => { toggleTool('tokens'); setArmed(undefined) }) } as MapTool] : []),
        ...(canShape ? [{ id: 'shape', group: 'table', label: 'Shapes', icon: <Ico as={Shapes} />, on: tool === 'shape', run: alone(() => { setShapeStart(undefined); toggleTool('shape') }) } as MapTool] : []),
        ...(isGM && !world?.shared && !building ? [{ id: 'show', group: 'table', label: SHOW_MAP, icon: <Ico as={Television} />, node: <ShowMapButton map={map} world={world} /> } as MapTool] : []),
        ...(isGM
          ? ([
              { id: 'select', group: 'mark', label: 'Select', icon: <Ico as={HandPalm} />, on: tool === 'select' && !seeShown, run: alone(() => setTool('select')) },
              { id: 'pin', group: 'mark', label: 'Pin', icon: <Ico as={MapPin} />, on: tool === 'pin', run: alone(() => toggleTool('pin')) },
              { id: 'region', group: 'mark', label: 'Region', icon: <Ico as={PolygonIcon} />, on: tool === 'region', run: alone(() => { setDraft([]); toggleTool('region') }) },
              { id: 'line', group: 'mark', label: 'Line', icon: <Ico as={LineSegments} />, on: tool === 'line', run: alone(() => { setDraft([]); toggleTool('line') }) },
              ...(building ? [] : [{ id: 'party', group: 'mark', label: 'Party', icon: <Ico as={FlagPennant} />, on: tool === 'party', run: alone(pickParty) }]),
              ...(hx && ownWorld ? [{ id: 'hex', group: 'mark', label: 'Hexes', icon: <Ico as={Hexagon} />, on: tool === 'hex', run: alone(() => toggleTool('hex')) }] : []),
              { id: 'see', group: 'map', label: seeWord, icon: <Ico as={Eye} />, on: seeShown, title: seeTitle, run: () => toggleSee() },
            ] as MapTool[])
          : []),
        ...(ownWorld ? [{ id: 'time', group: 'map', label: 'Time', icon: <Ico as={FilmStrip} />, on: showTime, run: () => setTimeBar(!showTime) } as MapTool] : []),
        ...(shownNow ? [{ id: 'names', group: 'map', label: 'Names', icon: <Ico as={Tag} />, on: showNames, run: () => setShowNames(!showNames) } as MapTool] : []),
        ...(ownWorld ? [{ id: 'layers', group: 'map', label: 'Layers', icon: <Ico as={Stack} />, on: layersShown, run: toggleLayers } as MapTool] : []),
        ...(isGM
          ? ([
              map.drawing
                ? { id: 'edit', group: 'map', label: 'Edit map', icon: <Ico as={PencilSimple} />, to: `${worldPath(worldId)}/maps/${map.id}/draw`, title: 'Change this map in the map builder' }
                : { id: 'edit', group: 'map', label: 'Draw on it', icon: <Ico as={PencilSimple} />, run: () => setDrawOn(true) },
              { id: 'print', group: 'map', label: mapOutName(), icon: <Ico as={DownloadSimple} />, run: () => setTakingOut(true) },
              { id: 'settings', group: 'map', label: 'Map settings', icon: <Ico as={SlidersHorizontal} />, on: showSettings, run: () => setShowSettings((x) => !x) },
            ] as MapTool[])
          : !canPrint()
            ? // (a phone's app can't print: the tile says where to)
              [{ id: 'print', group: 'map', label: 'Print', icon: <Ico as={Printer} />, run: () => toast(PRINT_ELSEWHERE) } as MapTool]
            : [{ id: 'print', group: 'map', label: 'Print', icon: <Ico as={Printer} />, to: `${worldPath(worldId)}/print/m/${map.id}?copy=players${atText ? `&at=${atText}` : ''}` } as MapTool]),
      ]
    : []
  const phoneBar = useMapBar(phoneTools)
  // What the Party, Line and Region tools ask for while they are picked: beside them on a laptop, in their sheet on a phone.
  const markControls = (
    <>
      {tool === 'pin' && <RoomNumbersTick on={numbering} onChange={setNumbering} />}
      {tool === 'party' && (
        <>
          <span className="muted small">{partyPin ? forDevice('Click where the party is now. (Or drag the marker.)') : forDevice('Click the map where the party is.')}</span>
          <Help topic="partyMarker" keep />
    </>
  )}
  {tool === 'line' && (
    <>
      <select value={lineKind} onChange={(e) => setLineKind(e.target.value as LineKind)} aria-label="Kind of line">
        {LINE_KINDS.map((k) => (
          <option key={k.kind} value={k.kind}>
            {k.label}
          </option>
        ))}
      </select>
      <span className="small mark-how">{forDevice('Click along its way, then Finish line.')}{!onTouch() && ' Enter ends it too.'}</span>
      {lineKind === 'border' && <span className="muted small">For a realm with its name across it, draw a Region and tick “Draw it as a realm”.</span>}
      <span className="muted">{draft.length} points</span>
      <button className="primary" disabled={draft.length < 2} onClick={finishLine}>
        Finish line
      </button>
      <button onClick={() => setDraft((d) => d.slice(0, -1))} disabled={!draft.length}>
        Undo point
      </button>
      <label className="inline-check small join-pins" title={forDevice('A click close to a pin puts the bend on the pin, so a road ends in the town and not beside it')}>
        <input type="checkbox" checked={joins} onChange={(e) => setJoining(e.target.checked)} /> Join to pins
      </label>
      <Help topic="mapLines" keep />
    </>
  )}
  {tool === 'region' && (
    <>
      <span className="small mark-how">{forDevice('Click each corner, then Finish region.')}{!onTouch() && ' Enter ends it too.'}</span>
      <span className="muted">{draft.length} points</span>
      <button className="primary" disabled={draft.length < 3} onClick={finishRegion}>
        Finish region
      </button>
      <button onClick={() => setDraft((d) => d.slice(0, -1))} disabled={!draft.length}>
        Undo point
      </button>
    </>
  )}
    </>
  )
  // The bar of the tool picked (Ruler, Tokens, Fog…): above the map on a laptop, in a sheet over its foot on a phone.
  const toolBars = (
    <>
      {tool === 'measure' && (
        <MeasureBar
          map={map}
          points={measure}
          isGM={isGM}
          onUndo={() => setMeasure((m) => m.slice(0, -1))}
          onClear={() => setMeasure([])}
          share={
            shownNow ? (
              <span className="row">
                <ShareRulerSwitch on={rulerShare} onChange={setRulerShare} /> <Help topic="sharedRuler" keep />
              </span>
            ) : undefined
          }
          onJourney={isGM && !world?.shared ? () => {
            // The measured line becomes a trip, its first point where the party sets out.
            setTrip(measure.map((at) => ({ at })))
            setTool('trip')
          } : undefined}
        />
      )}
      {tool === 'trip' && world && (
        <TripBar
          map={map}
          world={world}
          stops={trip}
          onUndo={() => setTrip((t) => t.slice(0, -1))}
          onClear={() => setTrip([])}
          session={inHand}
          entities={entities}
          onDone={() => {
            setTrip([])
            setTool('select')
          }}
        />
      )}
      {tool === 'shape' && (
        <div className="map-toolbar measure-bar shapes-bar">
          <span className="bar-name"><strong>Shapes</strong> <Help topic="mapShapes" /></span>
          {!shapeSize ? (
            <span className="muted small">{isGM ? 'Shapes need a map measured in feet: give it Squares in Map settings, or a scale in feet.' : 'Your GM hasn’t given this map squares yet.'}</span>
          ) : (
            <>
              <div className="segmented" role="group" aria-label="Kind of shape">
                {SHAPE_KINDS.map((k) => (
                  <button
                    key={k.kind}
                    className={shapeKind === k.kind ? 'on' : ''}
                    aria-pressed={shapeKind === k.kind}
                    onClick={() => {
                      setShapeKind(k.kind)
                      setShapeStart(undefined)
                    }}
                  >
                    <span aria-hidden>{k.icon}</span> {k.label}
                  </button>
                ))}
              </div>
              <label className="row small">
                {shapeKind === 'circle' ? 'Radius' : shapeKind === 'square' ? 'Side' : 'Length'}
                <input
                  className="hp-input"
                  type="number"
                  min={5}
                  max={500}
                  step={5}
                  value={feet}
                  onChange={(e) => setShapeFeet((f) => ({ ...f, [shapeKind]: Math.max(1, Math.min(1000, Number(e.target.value) || 0)) }))}
                  aria-label="Size in feet"
                />
                ft
              </label>
              <span className="muted small">
                {shapeStart ? forDevice('Now click the way it points.') : shapeKind === 'cone' || shapeKind === 'line' ? forDevice('Click where it starts, then the way it points.') : forDevice('Click where it goes.')}
                {shapeHere && ` This map is ${building ? 'private' : 'GM only'}: the shape stays on your screen.`}
              </span>
            </>
          )}
          {shapes.length > 0 && (
            <span className="shape-list row wrap">
              {shapes.map((x) => {
                const mine = isGM ? true : !x.gm && x.from?.uid === world?.shared?.me
                return (
                  <span key={x.id} className="chip shape-chip" style={{ ['--c' as string]: shapeColour(x) }}>
                    {shapeName(x)}
                    {mine && (
                      <button type="button" className="ghost small" aria-label={`Clear ${shapeName(x)}`} onClick={() => void clearShapes(marks, [x.id])}>
                        ×
                      </button>
                    )}
                  </span>
                )
              })}
              {isGM && shapes.length > 1 && (
                <button type="button" className="small" onClick={() => void clearShapes(marks, shapes.map((x) => x.id), gmMapId)}>
                  Clear all
                </button>
              )}
            </span>
          )}
        </div>
      )}
      {tool === 'tokens' && ownWorld && (
        <TokensBar
          hint={
            armed?.kind === 'party'
              ? forDevice('Click the map where the party stands: each character not on it yet goes on a square round that spot.')
              : armed
                ? forDevice(`Click the map where “${armed.kind === 'fighter' ? (fightOrder.find((c) => c.id === armed.id)?.name ?? 'they') : armed.kind === 'page' ? (byId.get(armed.id)?.name ?? 'they') : armed.name}” stands.`)
                : undefined
          }
          fight={
            editFight && fight && fight.combatants.length > 0 ? (
              <span className="row" role="group" aria-label="The fight">
                <button type="button" className="small" onClick={() => void stepTurn(editFight, -1, system)} disabled={!fight.activeId} aria-label="Back a turn">
                  ← Back
                </button>
                <button type="button" className="small primary" onClick={() => void stepTurn(editFight, 1, system)}>
                  {fight.activeId ? 'Next turn →' : 'Start the fight'}
                </button>
                {fight.activeId && (
                  <span className="small">
                    Round {fight.round}
                    {fightOrder.find((c) => c.id === fight.activeId) ? ` · ${fightOrder.find((c) => c.id === fight.activeId)!.name}’s turn` : ''}
                  </span>
                )}
              </span>
            ) : undefined
          }
        />
      )}
      {tool === 'grid-mark' && (
        <div className="map-toolbar measure-bar">
          <span className="small">{forDevice(gridCorner ? 'Now click the corner across from it.' : 'Zoom in, then click one corner of a square on the picture.')}</span><Help topic="mapSquares" keep />
          <button
            className="small"
            onClick={() => {
              setGridCorner(undefined)
              setTool('select')
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {tool === 'draw' && ownWorld && (
        <div className="map-toolbar measure-bar draw-bar">
          <span className="bar-name"><strong>Draw</strong> <Help topic="mapDrawing" /></span>
          {!shownNow ? (
            <span className="muted small">Drawings are for a map you’re showing players: use Show this map (live) first.</span>
          ) : (
            <>
              <div className="segmented" role="group" aria-label="Pen">
                <button type="button" className={pen === 'pointer' ? 'on' : ''} aria-pressed={pen === 'pointer'} onClick={() => setPen('pointer')} title="A line that fades a few seconds after you finish it">
                  Pointer
                </button>
                <button type="button" className={pen === 'marker' ? 'on' : ''} aria-pressed={pen === 'marker'} onClick={() => setPen('marker')} title="A line that stays until it’s wiped">
                  Marker
                </button>
              </div>
              <div className="segmented" role="group" aria-label="How it draws">
                {(['free', 'line', 'arrow'] as const).map((x) => (
                  <button key={x} type="button" className={drawWay === x ? 'on' : ''} aria-pressed={drawWay === x} onClick={() => setDrawWay(x)}>
                    {x === 'free' ? 'Free' : x === 'line' ? 'Line' : 'Arrow'}
                  </button>
                ))}
              </div>
              <GmLineButtons source={marks} mapId={gmMapId} by={asGM} />
              <CanDrawSwitch worldId={ownWorld.id} rules={ownWorld.gmScreen?.tokenRules} />
            </>
          )}
        </div>
      )}
      {tool === 'ping' && (
        <div className="map-toolbar measure-bar">
          <span className="small">{forDevice('Click the map to point at a spot. Everyone looking at this map sees it for a few seconds.')}</span><Help topic="ping" keep />
        </div>
      )}
      {tool === 'hex' && ownWorld && (
        <HexBar
          map={map}
          world={ownWorld}
          hx={hx}
          picked={hexPicked}
          onPick={setHexPicked}
          pins={allPins}
          tokens={tokenPins}
          tables={entities.filter((e) => e.type === 'table')}
          building={building}
          uncoverOnTap={uncoverOnTap}
          setUncoverOnTap={setUncoverOnTap}
          onOpenPin={(id) => {
            setEditingPin(id)
            select(id)
          }}
        />
      )}
      {placing && (
        <div className="map-toolbar measure-bar place-bar">
          <span className="small">
            <Ico as={MapPin} /> {forDevice('Click the map where')} “{placing.name}” is.
          </span>
          <button
            className="small"
            onClick={() => {
              setTool('select')
              setParams((prev) => {
                const q = new URLSearchParams(prev)
                q.delete('place')
                return q
              })
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </>
  )
  // Print and Export, one menu on a laptop and one box on a phone (src/mapOut.tsx).
  const mapOut = { map, building, fog: !!fog, ...(pictureList.length ? { hide: pictureList.map(pictureKey).filter((k) => hidden.has(k)).join('|') } : {}), day: atText ? { at: atText, words: dayText(calendar, t) } : undefined, onExport: () => setExporting(true) }
  const modals = (
    <>
      {isGM && takingOut && <MapOutBox {...mapOut} onClose={() => setTakingOut(false)} />}
      {isGM && drawOn && !map.drawing && <DrawOnPicture map={map} onClose={() => setDrawOn(false)} />}
      {isGM && exporting && (
        <ExportMap
          mapId={map.id}
          name={map.name}
          // an uploaded picture goes out as itself, with the roads, realms and key on it (17g): a picture only, never a
          // tabletop file (that would lose the walls and doors a .dd2vtt brought in)
          drawing={exportDrawing ?? drawingOn(map, 'world')}
          fog={fog}
          width={map.width}
          height={map.height}
          mapKey={numbered ? keyEntries : undefined}
          playersKey={numbered ? playersKey : undefined}
          day={at ? t : undefined}
          hiddenLayers={hidden}
          onClose={() => setExporting(false)}
        />
      )}
    </>
  )
  // What is open beside the map: a pin, the Tokens list, What players see, the key, the layers or the settings.
  const panelOn = !!(selected || showSettings || (showLayers && ownWorld) || (showKey && numbered) || tokensOn || (isGM && selectedToken) || (isGM && seeOpen))
  // What players see: the fog's tools, how the fog lifts (Party's view: a game world's own map) and the light.
  const hasWalls = fileWalls.length > 0 || exportDrawing?.scene === 'battle'
  const seePanel = isGM && seeOpen && (
    <PlayersSeePanel
      title={seeWord}
      onClose={() => toggleSee(false)}
      look={ownWorld && !building ? <AsPlayersSwitch map={map} on={asPlayers} setOn={setAsPlayers} /> : undefined}
      fog={
        <FogBar
          map={map}
          tool={tool}
          setTool={(t) => {
            setTool(t)
            setDraft([])
            setFogCorner(undefined)
            setRoomNote('')
          }}
          mode={fogMode}
          setMode={setFogMode}
          size={fogSize}
          setSize={setFogSize}
          corner={!!fogCorner}
          rooms={hasRooms}
          note={roomNote}
          draft={draft.length}
          onFinish={finishFogShape}
          onUndoPoint={() => setDraft((d) => d.slice(0, -1))}
        />
      }
      lifts={
        ownWorld && !building ? (
          <>
            <UncoverChoice map={map} />
            {stored && (
              <NobodyToLook
                map={map}
                tokens={tokenPins}
                loans={ownWorld.gmScreen?.tokenLoans}
                marker={!!partyMarker}
                party={party.length}
                onPutDown={() => {
                  // the Tokens tool's “Put the whole party down”: the next click says where, and then this panel is back
                  setArmed({ kind: 'party', back: true })
                  setTool('tokens')
                }}
                onSwap={() => setPartyWay('tokens')}
              />
            )}
            <TheySeeBox map={map} />
          </>
        ) : undefined
      }
      light={
        !building && (
          <LightBar
            map={map}
            placing={tool === 'light'}
            setPlacing={(on) => setTool(on ? 'light' : 'select')}
            kind={lightKind}
            setKind={setLightKind}
            look={lightLook}
            setLook={setLightLook}
            selected={pickedLight}
            setSelected={setPickedLight}
            hasParty={!!partyPin}
            partyTokens={partyTokensOf(tokenPins).length > 0}
            darkSight={ownWorld && <DarkSight map={map} tokens={tokenPins} loans={ownWorld.gmScreen?.tokenLoans} pages={byId} />}
          />
        )
      }
      more={
        !building && (
          <>
            <span className="muted small">{lightNote(hasWalls)}</span>
            {doorList.length > 0 && <DoorsNote />}
          </>
        )
      }
    />
  )
  const panel = panelOn && (
    <aside className={`map-panel ${showSettings ? 'settings' : 'sheet'}`} ref={card} tabIndex={-1} onKeyDown={pinKeys.onCardKey}>
      {showSettings && isGM ? (
        <MapSettings
          map={map}
          world={ownWorld}
          entities={entities}
          onClose={() => setShowSettings(false)}
          onDeleted={() => navigate(`${worldPath(worldId)}/maps`)}
          onMarkSquare={() => {
            setShowSettings(false)
            setGridCorner(undefined)
            setTool('grid-mark')
          }}
          onExplore={alone(() => {
            setShowSettings(false)
            setTool('hex')
          })}
        />
      ) : isGM && (tokensOn || selectedToken) ? (
        <TokensPanel
          map={map}
          tokens={tokenPins}
          pages={byId}
          entities={entities}
          party={party}
          fighters={fightOrder}
          armed={armed}
          setArmed={setArmed}
          selected={selectedToken}
          moveIt={moveIt}
          select={select}
          showList={tokensOn}
          hitBox={(c) =>
            editFight ? (
              <MapHitBox
                c={c}
                edit={editFight}
                thresholds={gameOf(system) === 'daggerheart' && c.entityId ? thresholdsOf(byId.get(c.entityId)) : undefined}
              />
            ) : null
          }
          seenFight={seenFight?.combatants}
          movers={ownWorld ? { worldId: ownWorld.id, people, players: whoPlays, loans: ownWorld.gmScreen?.tokenLoans } : undefined}
          marker={partyMarker}
          onPartyWay={(way) => void setPartyWay(way)}
          onFightFromTokens={
            fightSession && fightSession.worldId === worldId && !world?.shared
              ? async () => {
                  const r = await fightFromTokens(fightSession.id, map.id, byId)
                  if (r?.count) toast(`${r.count === 1 ? 'One token is' : `${r.count} tokens are`} in the fight now${fightSession.title ? `, in “${fightSession.title}”` : ''}.`, r.undo)
                }
              : undefined
          }
          sessionHome={`${worldPath(worldId)}/session`}
          more={
            ownWorld && (
              <>
                <NoNumberLine combat={fight} system={system} loose={!!fight?.activeId && fightSession?.id !== liveId && !!ownWorld.cloud?.enabled && shownNow && !ownWorld.gmScreen?.tokenRules?.anyTurn} />
                <TokensMore
                  map={map}
                  startHidden={startHidden}
                  setStartHidden={setStartHidden}
                  doors={doorList.length > 0 ? <DoorsNote /> : undefined}
                  onUncover={() => toggleSee(true)}
                  // Players move their own tokens through the live link, so only in a world they've joined (synced).
                  players={
                    ownWorld.cloud?.enabled ? (
                      <>
                        <TokenRulesSwitches worldId={ownWorld.id} rules={ownWorld.gmScreen?.tokenRules} />
                        {shownNow && <WipeDrawingsButton source={marks} mapId={gmMapId} by={asGM} small />}
                      </>
                    ) : undefined
                  }
                />
              </>
            )
          }
          onClose={() => {
            setTool('select')
            setArmed(undefined)
          }}
        />
      ) : selected?.party ? (
        <PartyPanel pin={selectedRaw ?? selected} map={map} moveIt={moveIt} onClose={() => select()} />
      ) : selected ? (
        isGM && editingPin === selected.id ? (
          <PinEditor
            key={selected.id}
            pin={selectedRaw ?? selected}
            entities={entities}
            maps={allMaps.filter((m) => m.id !== map.id)}
            layers={[...layerNames, ...elsewhere]}
            times={
              <PinTimes
                pin={selectedRaw ?? selected}
                calendar={calendar}
                t={t}
                isNow={!at}
                onShow={(day) => {
                  pickDay(day)
                  setTimeBar(true)
                }}
              />
            }
            onClose={() => select()}
            onDone={() => {
              setEditingPin(undefined)
              setReshape(undefined)
            }}
            reshaping={!!reshaping}
            onReshape={(on) => setReshape(on && selected.points ? { id: selected.id, before: selected.points, stage: stageAt(selected, calendar, t) } : undefined)}
            onPutBack={reshaping && reshaping.before !== selected.points ? () => void reshapeTo(selected.id, reshaping.before) : undefined}
            onKind={setLineKind}
            map={map}
            joins={joins}
            onJoins={setJoining}
          />
        ) : (
          <PinDetails
            pin={selected}
            map={map}
            pins={onMap}
            dates={[spanText(calendar, selected), away ? `Not on the map on ${dayText(calendar, t)}` : ''].filter(Boolean).join('. ')}
            entity={selected.entityId ? byId.get(selected.entityId) : undefined}
            entities={entities}
            maps={allMaps.filter((m) => m.id !== map.id)}
            onClose={() => select()}
            onEdit={isGM ? () => setEditingPin(selected.id) : undefined}
            moveIt={moveIt}
            fog={isGM && selected.kind === 'region' && selected.points && map.fog?.on ? <RegionFog map={map} pin={selected} /> : undefined}
            scenes={
              isGM && inHand && world
                ? (inHand.prep?.scenes ?? [])
                    .filter((x) => x.pinId === selected.id)
                    .map((x) => ({ id: x.id, text: x.text, start: () => goToScene(world, inHand, x, ask) }))
                : []
            }
            sessionName={inHand ? `#${inHand.number} ${inHand.title}` : undefined}
          />
        )
      ) : seePanel ? (
        seePanel
      ) : showLayers && ownWorld ? (
        <LayersPanel world={ownWorld} mapId={map.id} pins={allPins} elsewhere={elsewhere}
          pictures={
            (takesPictures(map) || pictureList.length > 0) && (
              <PictureLayers world={ownWorld} map={map} list={pictureList} hidden={hidden} setHidden={setHidden} onTry={(id, solid) => setTrying(solid === undefined ? undefined : { id, solid })} />
            )
          }
          hidden={hidden}
          setHidden={setHidden}
          onClose={() => setShowLayers(false)}
        />
      ) : (
        <MapKeyPanel entries={keyEntries} onPick={(id) => select(id)} onClose={() => setShowKey(false)} isGM={isGM} mapId={map.id} H={map.height} />
      )}
    </aside>
  )
  // On a phone the tool picked puts its options in one sheet over the foot of the map, with what is
  // open beside the map (the Tokens list) under them; a pin or the key alone keep their own sheet.
  const SHEET_NAMES: Partial<Record<Tool, string>> = { measure: 'Ruler', trip: 'Trip', ping: 'Ping', draw: 'Draw', tokens: 'Tokens', shape: 'Shapes', pin: 'Pin', region: 'Region', line: 'Line', party: 'Party', hex: 'Hexes', 'grid-mark': 'Squares' }
  const sheetName = placing ? 'Place it' : seeShown ? seeWord : SHEET_NAMES[tool]
  const SHEET_HELP: Partial<Record<Tool, HelpTopic>> = { measure: 'ruler', trip: 'trip', ping: 'ping', draw: 'mapDrawing', tokens: 'mapTokens', shape: 'mapShapes', line: 'mapLines', party: 'partyMarker', hex: 'hexcrawl', 'grid-mark': 'mapSquares' }
  const sheetHelp = placing ? undefined : seeShown ? 'playersSee' : SHEET_HELP[tool]
  const sheetIcon = phoneTools.find((x) => (seeShown ? x.id === 'see' : x.id === tool))?.icon
  const closeSheet = () => {
    setSeeOpen(false)
    setArmed(undefined)
    setDraft([])
    setTool('select')
    if (placing)
      setParams((prev) => {
        const q = new URLSearchParams(prev)
        q.delete('place')
        return q
      })
  }
  const sheet = sheetName ? (
    <ToolSheet title={sheetName} icon={sheetIcon} help={sheetHelp && <Help key={sheetHelp} topic={sheetHelp} keep />} onClose={closeSheet} toolKey={sheetName}>
      {toolBars}
      {(tool === 'party' || tool === 'line' || tool === 'region') && <div className="map-toolbar measure-bar mark-bar">{markControls}</div>}
      {tool === 'pin' && (
        <div className="map-toolbar measure-bar">
          <span className="small">{numbering ? 'Tap each room in turn.' : 'Tap the map where the pin goes.'}</span>
          {markControls}
        </div>
      )}
      {panel}
    </ToolSheet>
  ) : (
    panel
  )
  const allTools = isGM && (
    <AllToolsSheet
      tools={phoneTools}
      bar={phoneBar.bar}
      toggle={phoneBar.toggle}
      reset={phoneBar.reset}
      changed={phoneBar.changed}
      onClose={() => setAllOpen(false)}
      help={<Help topic="mapView" />}
      building={building}
    />
  )
  // A worldbuilding world has no Build | Play switch: its toolbar leads with the building tools (17i).
  const buildFirst = isGM && building && !sides
  const playTools = (
    showPlay && (
            <>
          <div className="segmented">
            <button
              className={tool === 'measure' ? 'on' : ''}
              aria-pressed={tool === 'measure'}
              onClick={() => {
                setMeasure([])
                setTool(tool === 'measure' ? 'select' : 'measure')
              }}
              title="Measure a distance (and how long it takes to travel)"
            >
              <Ico as={Ruler} /> Ruler
            </button>
            {isGM && !world?.shared && (
              <button className={tool === 'trip' ? 'on' : ''} aria-pressed={tool === 'trip'} onClick={() => (tool === 'trip' ? setTool('select') : startTrip())} title="Plan a trip: tap the stops, see the arrival date, then Set out or Skip to arrival">
                <Ico as={Path} /> Trip
              </button>
            )}
            {cloudId && (
              <button className={tool === 'ping' ? 'on' : ''} aria-pressed={tool === 'ping'} onClick={() => setTool(tool === 'ping' ? 'select' : 'ping')} title={forDevice('Click the map to point at a spot for everyone looking at this map')}>
                <Ico as={Crosshair} /> Ping
              </button>
            )}
            {ownWorld && !building && (
              <button className={tool === 'draw' ? 'on' : ''} aria-pressed={tool === 'draw'} onClick={() => setTool(tool === 'draw' ? 'select' : 'draw')} title="Draw on the map you’re showing players, for everyone looking at it">
                <Ico as={PencilLine} /> Draw
              </button>
            )}
            {ownWorld && !building && (
              <button
                className={tool === 'tokens' ? 'on' : ''}
                aria-pressed={tool === 'tokens'}
                onClick={() => {
                  setTool(tool === 'tokens' ? 'select' : 'tokens')
                  setArmed(undefined)
                }}
                title="Tokens: the party, the combatants and anyone else standing on this map"
              >
                <Ico as={UserCircle} /> Tokens
              </button>
            )}
            {canShape && (
              <button
                className={tool === 'shape' ? 'on' : ''}
                aria-pressed={tool === 'shape'}
                onClick={() => {
                  setShapeStart(undefined)
                  setTool(tool === 'shape' ? 'select' : 'shape')
                }}
                title="Put a spell shape on the map (a circle, cone, line or square) for everyone looking at it"
              >
                <Ico as={Shapes} /> Shapes
              </button>
            )}
          </div>
          {/* On every map: put it on players' screens (the GM), and print it (a player prints their own copy). */}
          {isGM && !world?.shared && !building && (
            <>
              <ShowMapButton map={map} world={world} />
              <Help topic="liveMap" keep />
            </>
          )}
            </>
          )
  )
  // (a player's: the GM's is in Export or print, on Build)
  const printTool = !isGM && (
    !canPrint() ? (
            <PrintElsewhere short />
          ) : (
            <Link className="button" to={`${worldPath(worldId)}/print/m/${map.id}?copy=players${atText ? `&at=${atText}` : ''}`} title="Print this map, or save it as a PDF">
              <Ico as={Printer} /> Print
            </Link>
          )
  )
  return (
    <div className={`map-page${phone && shownNow ? ' live-now' : ''}${isGM ? '' : ' few-tools'}`}>
      <div className="map-toolbar">
        <Link className="map-back" to={`${worldPath(worldId)}/maps`} aria-label="All maps">
          ← <span>Maps</span>
        </Link>
        <h1 className="map-title">{map.name}</h1> {isGM && <MapVisibility map={map} compact />} <Help topic="mapView" />
        <MapUpLink mapId={map.id} />
        <div className="row map-quick">
          {/* (a phone running a live map keeps this row to one line: Names and Layers are in All tools then, 6.3a) */}
          {!(phone && shownNow) && (
            <button type="button" className={`names-toggle ${showNames ? 'on' : ''}`} aria-pressed={showNames} onClick={() => setShowNames(!showNames)} title="Show the pins’ names on the map">
              <Ico as={Tag} /> Names
            </button>
          )}
          {partyPin ? (
            <button type="button" className="where-we-are" onClick={() => select(partyPin.id)} title="Where the party is on this map">
              <Ico as={Flag} /> <span className="where-text">{isGM ? 'The party' : 'You are here'}</span>
            </button>
          ) : herePin && (
            <button type="button" className="where-we-are" onClick={() => select(herePin.id)} title="Where the party is now">
              <Ico as={NavigationArrow} /> <span className="where-text">{isGM ? 'The party' : 'We’re'} at {here.place!.name}</span>
            </button>
          )}
          <Help topic="pinNames" keep />
          {numbered && keyEntries.length > 0 && (
            <button
              type="button"
              className={`key-toggle ${showKey ? 'on' : ''}`}
              aria-pressed={showKey}
              onClick={() => {
                setShowKey(!showKey)
                if (!showKey) setSeeOpen(false)
              }}
              title="The numbered key: what each number on the map is"
            >
              <Ico as={ListNumbers} /> Key
            </button>
          )}
          {/* (Layers, Time and Map settings are on Build, with the tools that set up the map) */}
          {ownWorld && showBuild && !(phone && shownNow) && (
            <button
              type="button"
              className={`layers-toggle ${layersShown ? 'on' : ''}`}
              aria-pressed={layersShown}
              onClick={toggleLayers}
              title="This map’s layers: name them, order them, show and hide them"
            >
              <Ico as={Stack} /> Layers
            </button>
          )}
          {ownWorld && !phone && showBuild && timeToggle}
          {/* (beside Names, Layers and Time, so the row of tools under them stays short: MAPSBUILD-23) */}
          {isGM && !phone && showBuild && (
            <button type="button" className={showSettings ? 'on' : ''} aria-pressed={showSettings} onClick={() => setShowSettings((s) => !s)} title="This map’s name, scale, grid, hexes and picture">
              <Ico as={SlidersHorizontal} /> Map settings
            </button>
          )}
        </div>
        {!phone && <div className="row map-tools">
          {/* Build | Play (11c): the GM's tools one side at a time; a player, and a worldbuilding world, have every tool here at once */}
          {sides && <MapSideSwitch side={side} onChange={pickSide} />}
          {sides && showPlay && (
            <button className={tool === 'select' && !seeShown ? 'on' : ''} aria-pressed={tool === 'select' && !seeShown} onClick={() => setTool('select')} title="Select and move">
              <Ico as={HandPalm} /> Select
            </button>
          )}
          {/* In a worldbuilding world the building tools come first, and these after them (17i) */}
          {!buildFirst && playTools}
          {printTool}
          {isGM && showBuild && (
            <>
            <div className="segmented">
              <button className={tool === 'select' && !seeShown ? 'on' : ''} aria-pressed={tool === 'select' && !seeShown} onClick={() => setTool('select')} title="Select and move">
                <Ico as={HandPalm} /> Select
              </button>
              <button className={tool === 'pin' ? 'on' : ''} aria-pressed={tool === 'pin'} onClick={() => setTool('pin')} title={forDevice('Click the map to drop a pin')}>
                <Ico as={MapPin} /> Pin
              </button>
              <button
                className={tool === 'region' ? 'on' : ''}
                aria-pressed={tool === 'region'}
                onClick={() => {
                  setDraft([])
                  setTool('region')
                }}
                title={forDevice('Click points to outline an area')}
              >
                ⬠ Region
              </button>
              <button
                className={tool === 'line' ? 'on' : ''}
                aria-pressed={tool === 'line'}
                onClick={() => {
                  setDraft([])
                  setTool('line')
                }}
                title={forDevice('Click points along a road, river or border')}
              >
                <Ico as={LineSegments} /> Line
              </button>
              {/* Not in a worldbuilding world: left out, as on a phone (a `hidden` mark loses to the button's own style). */}
              {!building && (
                <button className={tool === 'party' ? 'on' : ''} aria-pressed={tool === 'party'} onClick={pickParty} title={forDevice('Click the map where the party is: the party marker goes (or moves) there')}>
                  <Ico as={Flag} /> Party
                </button>
              )}
            </div>
            {!map.drawing && (
              <button onClick={() => setDrawOn(true)} title="Add pieces, labels, roads, walls and secrets on top of this picture with the map builder">
                <Ico as={PencilSimple} /> Draw on it
              </button>
            )}
            {map.drawing && (
              <Link className="button" to={`${worldPath(worldId)}/maps/${map.id}/draw`} title="Change this map in the map builder">
                <Ico as={PencilSimple} /> Edit map
              </Link>
            )}
            {hx && ownWorld && (
              <button className={tool === 'hex' ? 'on' : ''} aria-pressed={tool === 'hex'} onClick={() => setTool(tool === 'hex' ? 'select' : 'hex')} title="Hexcrawl: tap a hex to see its number and ground, uncover it, write its key note or move the party into it">
                <Ico as={Hexagon} /> Hexes
              </button>
            )}
            </>
          )}
          {/* What players see (12b), on both sides: the fog, how it lifts and the light, in one panel beside the map */}
          {isGM && (
            <button className={seeShown ? 'on' : ''} aria-pressed={seeShown} onClick={() => toggleSee()} title={seeTitle}>
              <Ico as={Eye} /> {seeWord}
            </button>
          )}
          {isGM && showBuild && <MapOutMenu {...mapOut} />}
          {buildFirst && playTools}
        </div>}
      </div>
      {!phone && toolBars}
      {modals}
      {hideable.length > 0 && <LayersBar layers={layers} pictures={pictureList} hidden={hidden} setHidden={setHidden} fold={!!ownWorld} />}
      <div className={`map-body${playing ? ' gliding' : ''}`}>
        {/* Party, Line and Region ask for their clicks in a strip over the map on a laptop, so the toolbar
            never wraps and the map never moves while a shape is drawn (in their sheet on a phone) */}
        {!phone && (tool === 'party' || tool === 'line' || tool === 'region' || (tool === 'pin' && isGM)) && <div className="map-toolbar map-mark-strip">{markControls}</div>}
        <MapContainer
          className={`leaflet-map tool-${tool}`}
          crs={L.CRS.Simple}
          bounds={bounds}
          maxBounds={bounds.pad(0.5)}
          minZoom={-5}
          maxZoom={4}
          zoomSnap={0.25}
          attributionControl={false}
        >
          <MapPicture file={age.url ? age.file : lifted.url ? lifted.file : file} url={age.url ?? lifted.url ?? url} bounds={bounds} />
          {/* (an earlier picture of the map has none: they lie over today's) */}
          {isGM &&
            !agePicture &&
            visiblePictures(pictureList, hidden).map((l) => <PictureOver key={l.id} layer={l} solid={trying?.id === l.id ? trying.solid : solidOf(l)} above={pictureList.length - pictureList.findIndex((x) => x.id === l.id)} bounds={bounds} />)}
          {map.grid && (map.grid.lines || (isGM && showSettings)) && (!map.drawing || !!underlayOf(map)) && <GridLines key={map.grid.lines ? 'lines' : 'faint'} grid={map.grid} width={map.width} height={map.height} faint={!map.grid.lines} />}
          {hx && <HexLines map={map} hx={hx} gm={isGM} crawl={isGM ? ownWorld?.gmScreen?.hexcrawl?.[map.id] : undefined} picked={tool === 'hex' ? hexPicked : undefined} />}
          {fog && <FogLayer map={map} bounds={bounds} opacity={isGM ? 0.6 : 1} />}
          {allDark && <p className="map-all-dark">{ALL_DARK}</p>}
          {isGM && <DarkLayer map={map} bounds={bounds} party={partyPin?.visibility === 'players' ? partyPin.position : undefined} />}
          {isGM && <Flames map={map} />}
          {isGM && !building && selectedToken && <DarkReach map={map} token={selectedToken} page={selectedToken.entityId ? byId.get(selectedToken.entityId) : undefined} />}
          {isGM && seeOpen && <LightMarkers map={map} selected={pickedLight} setSelected={setPickedLight} />}
          <ClickHandler
            onClick={(pos) => {
              if (carry.carried) carry.drop(pos)
              else if (tool.startsWith('fog')) fogClick(pos)
              else if (tool === 'light') void addLight(map, lightKind, pos, lightLook).then(setPickedLight)
              else if (tool === 'measure') setMeasure((m) => [...m, pos])
              else if (tool === 'trip') setTrip((t) => [...t, { at: pos }])
              else if (tool === 'grid-mark') markSquare(pos)
              else if (tool === 'shape') placeShape(pos)
              else if (tool === 'tokens') void placeArmed(pos)
              else if (tool === 'ping') {
                // A ping on a map players can't see stays on the GM's screen, so its id never goes out.
                if (cloudId) void sendPing(cloudId, gmMapId, pos, isGM ? 'GM' : me.who, isGM && map.visibility !== 'players')
              } else if (tool === 'pin') addPin(pos)
              else if (tool === 'party') void placeParty(pos)
              else if (tool === 'hex') hexClick(pos)
              else if (tool === 'line') setDraft((d) => [...d, joined(pos)])
              else if (tool === 'region') setDraft((d) => [...d, pos])
              else if (!reshaping) {
                // (while reshaping, a click that misses a dot shouldn't close the line being shaped)
                setTapped(undefined)
                select()
              }
            }}
          />
          {isGM && fog && tool === 'fog-circle' && <FogBrush radius={fogRadius} mode={fogMode} onStroke={fogStroke} />}
          <ZoomWatcher bounds={bounds} onChange={setZoomedIn} />
          <MapHandle
            onMap={(m) => {
              leaflet.current = m
            }}
          />
          <MapOpens mapId={map.id} bounds={bounds} party={partyAt} picked={!!selected || !!selectedToken} tool={tool !== 'select'} />
          <RoomForNames />
          <WholeMapButton bounds={bounds} />
          <FocusPin pin={selected ?? selectedToken} />
          {pins.map((p) => {
            const entity = p.entityId ? byId.get(p.entityId) : undefined
            const isHere = p.id === herePin?.id
            const label = `${isHere ? (isGM ? 'The party is here · ' : 'You are here · ') : ''}${statusIcon(entity)} ${p.label || entity?.name || 'Pin'}`.trim()
            const handlers = {
              click: (ev: L.LeafletMouseEvent) => {
                // Something is being moved: a press on a pin puts it there.
                if (carry.carried) {
                  L.DomEvent.stopPropagation(ev)
                  return carry.drop([ev.latlng.lat, ev.latlng.lng])
                }
                // Planning a trip: a pin is a stop, by name (and a place's page, so arriving moves the party there).
                if (tool === 'trip') {
                  // a road or a realm isn't a stop: the click goes on to the map, and the stop lands where it was clicked
                  if (p.kind === 'line' || isRealm(p)) return
                  if (p.party) {
                    L.DomEvent.stopPropagation(ev)
                    if (p.position) setTrip((t) => [...t, { at: p.position! }])
                    return
                  }
                  L.DomEvent.stopPropagation(ev)
                  const at = pinSpot(p)
                  const stop = (e?: Entity) => at && setTrip((t) => [...t, { at, name: p.label || e?.name || undefined, entityId: e && isPlace(e) ? e.id : undefined }])
                  // (clicked in the moment before the world's pages are read: its page is asked for, or the trip would end nowhere)
                  if (entity || !p.entityId) stop(entity)
                  else void db.entities.get(p.entityId).then(stop)
                  return
                }
                // Drawing a line: a click on a pin puts a bend there (on the pin itself, with "Join to pins" on).
                if (tool === 'line' && (p.position || p.pieceId) && !p.party) {
                  L.DomEvent.stopPropagation(ev)
                  const at = joins ? pinSpot(p) : undefined
                  // (Enter on the pin the line has just reached ends it there, as Enter on the map does)
                  const end = draft[draft.length - 1]
                  if (ev.type === 'keydown' && at && draft.length > 1 && end[0] === at[0] && end[1] === at[1]) return void finishLine()
                  setDraft((d) => [...d, at ? [at[0], at[1]] : [ev.latlng.lat, ev.latlng.lng]])
                  return
                }
                if (tool !== 'select') return
                L.DomEvent.stopPropagation(ev)
                // first tap on a touch screen: just show the name (unless it's already showing)
                if (touch && !namesOn && tapped !== p.id && selectedId !== p.id) {
                  setTapped(p.id)
                  ;(ev.target as L.Layer).openTooltip?.(ev.latlng)
                  return
                }
                setTapped(undefined)
                select(p.id)
              },
            }
            const secret = isGM && p.visibility === 'gm'
            // Its name, and Enter or Space (A11Y-1). They press the pin at its own spot, whatever tool is in hand.
            const spot = pinSpot(p)
            Object.assign(
              handlers,
              pinKeys.keys(p.id, p.party ? (isGM ? PARTY_LABEL : 'You are here') : label, {
                open: tool === 'select' ? () => select(p.id) : undefined,
                about: secret ? words.hidden : undefined,
                press: (ev) => spot && handlers.click({ ...ev, latlng: { lat: spot[0], lng: spot[1] } } as L.LeafletMouseEvent),
              }),
            )
            // a linked piece on a drawn map: the piece itself is what you click, so only its outline shows,
            // faintly for the GM and on hover for players
            const pieceKey = nameKey(p.label || entity?.name || '')
            const pieceName = !!p.pieceId && namesOn && !!pieceKey && pieceNames.get(pieceKey) === 1 && !written(pieceKey)
            // (its name is on the picture already: no tag beside it, though pointing at it still says it)
            const twice = !isHere && written(p.label || entity?.name || '')
            const areaTag = areaNamesOn && !twice
            if (p.pieceId && p.points)
              return (
                <Polygon
                  key={`${p.id}-${p.id === selectedId}-${p.visibility}`}
                  positions={p.points}
                  pathOptions={{
                    className: `piece-pin${p.id === selectedId ? ' on' : ''}${isGM ? ' for-gm' : ''}`,
                    color: 'var(--pick)',
                    weight: 2,
                    fillColor: 'var(--pick)',
                    dashArray: p.visibility === 'gm' ? '6 4' : undefined,
                  }}
                  eventHandlers={handlers}
                >
                  <PinName key={isHere ? 'here' : areaTag || pieceName ? 'name' : 'hover'} secret={secret} label={label} on={areaTag || pieceName || isHere} center here={isHere} />
                  {numbered && p.number ? <PinNumber n={p.number} /> : null}
                </Polygon>
              )
            if (p.kind === 'line' && p.points)
              return (
                <PinLine key={p.id} pin={p} selected={p.id === selectedId} faint={p.visibility === 'gm' || (away && p.id === selectedId)} handlers={handlers}>
                  <PinName key={isHere ? 'here' : areaTag ? 'name' : 'hover'} secret={secret} label={label} on={areaTag || isHere} center here={isHere} />
                </PinLine>
              )
            if (isRealm(p) && p.points)
              return (
                <Fragment key={p.id}>
                  <PinRealm pin={p} selected={p.id === selectedId} faint={p.visibility === 'gm' || (away && p.id === selectedId)} handlers={handlers}>
                    {showNames && !isHere ? null : <PinName key={isHere ? 'here' : 'hover'} secret={secret} label={label} on={isHere} center here={isHere} />}
                    {numbered && p.number ? <PinNumber n={p.number} /> : null}
                  </PinRealm>
                  {showNames && !isHere && realmSpots.get(p.id) && <RealmNameAt pin={p} secret={secret} label={p.label || entity?.name || 'Realm'} at={realmSpots.get(p.id)!} />}
                </Fragment>
              )
            if (p.kind === 'region' && p.points)
              return (
                <Polygon
                  key={p.id}
                  positions={p.points}
                  pathOptions={{
                    color: p.color,
                    weight: p.id === selectedId ? 3 : 1.5,
                    fillOpacity: p.id === selectedId ? 0.35 : 0.15,
                    dashArray: p.visibility === 'gm' ? '6 4' : undefined,
                  }}
                  eventHandlers={handlers}
                >
                  <PinName key={isHere ? 'here' : areaTag ? 'name' : 'hover'} secret={secret} label={label} on={areaTag || isHere} center here={isHere} />
                  {numbered && p.number ? <PinNumber n={p.number} /> : null}
                </Polygon>
              )
            if (!p.position) return null
            if (p.party)
              return (
                <Marker
                  key={p.id}
                  position={carriedId === p.id ? carry.carried!.at : p.position}
                  icon={partyIcon({ active: p.id === selectedId, gm: isGM && p.visibility === 'gm' })}
                  title={isGM ? PARTY_LABEL : 'You are here'}
                  alt={isGM ? PARTY_LABEL : 'You are here'}
                  zIndexOffset={500}
                  draggable={isGM && tool === 'select'}
                  eventHandlers={{
                    ...handlers,
                    dragend: async (ev) => {
                      const ll = (ev.target as L.Marker).getLatLng()
                      const undo = await putParty(map, [ll.lat, ll.lng])
                      toast('The party marker moved.', undo)
                    },
                  }}
                >
                  <PinName key={namesOn ? 'name' : 'hover'} label={isGM ? PARTY_LABEL : 'You are here'} on={namesOn} here />
                </Marker>
              )
            return (
              <Marker
                key={p.id}
                position={carriedId === p.id ? carry.carried!.at : p.position}
                icon={pinIcon(p, entity, p.id === selectedId, isHere, numbered ? p.number : undefined, away && p.id === selectedId)}
                title={label}
                alt={label}
                draggable={isGM && tool === 'select'}
                eventHandlers={{
                  ...handlers,
                  dragend: (ev) => {
                    const ll = (ev.target as L.Marker).getLatLng()
                    void movePinHere(p, [ll.lat, ll.lng])
                  },
                }}
              >
                <PinName key={isHere ? 'here' : namesOn && !twice ? 'name' : 'hover'} secret={secret} label={label} on={(namesOn && !twice) || isHere} here={isHere} />
              </Marker>
            )
          })}
          {draft.length > 0 && <MarkLine positions={tool === 'line' && !lineLook(lineKind).straight ? smooth(draft) : draft} dash="4 4" />}
          {(tool === 'line' || tool === 'region') && draft.map((pt, i) => <Marker key={i} position={pt} icon={measureDot} interactive={false} />)}
          {reshaping && selected && (
            <Reshape
              pin={selected}
              onNudge={(bend, by) => void reshapeTo(selected.id, (saved) => saved.map((q, i) => (i === bend ? [q[0] + by[0], q[1] + by[1]] : q)))}
              onChange={(points) => {
                // a bend of a line dragged onto a pin joins it (the one bend that moved)
                const was = selected.points ?? []
                const next = selected.kind === 'line' && points.length === was.length ? points.map((q, i) => (q[0] !== was[i][0] || q[1] !== was[i][1] ? joined(q, selected.id) : q)) : points
                void reshapeTo(selected.id, next)
              }}
            />
          )}
          {tool === 'trip' && trip.length > 0 && (
            <>
              <MarkLine positions={trip.map((t) => t.at)} colour="var(--pick)" weight={4} className="trip-line" />
              {trip.map((t, i) => (
                <Marker key={i} position={t.at} icon={measureDot} interactive={false} />
              ))}
            </>
          )}
          {tool === 'measure' && measure.length > 0 && (
            <>
              <MarkLine positions={measure} colour="var(--pick)" dash="8 6" className="measure-line" />
              {measure.map((pt, i) => (
                <Marker key={i} position={pt} icon={measureDot} interactive={false} />
              ))}
            </>
          )}
          <ShapesLayer shapes={shapes} preview={preview} />
          {drawn && <StoreDrawings {...drawn} size={[map.height, map.width]} skipRulerOf={asGM} />}
          {tool === 'draw' && shownNow && <DrawCatcher on drag={strokeDrag} colour={GM_COLOUR} />}
          {tokens.length > 0 && (
            <TokensLayer
              tokens={tokens}
              ground={ground}
              picked={isGM ? selectedToken?.id : undefined}
              // The GM picks and drags tokens with Select or Tokens; with any other tool a click goes through to the map.
              interactive={isGM && (tool === 'select' || tool === 'tokens')}
              onPick={isGM ? (id) => (carry.carried ? carry.drop(tokens.find((x) => x.id === id && id !== carriedId)?.at) : select(id)) : undefined}
              carried={carry.carried?.token ? carry.carried : undefined}
              canMove={() => !carriedId}
              keys={isGM && (tool === 'select' || tool === 'tokens') ? (x) => pinKeys.keys(x.id, x.name, { open: () => select(x.id), press: () => {}, about: x.hidden ? words.hidden : undefined }) : undefined}
              // The GM's own drag goes anywhere: walls and the fog stop only players' moves (src/tokenMoves.ts).
              onMove={
                isGM
                  ? moveTokenHere
                  : undefined
              }
            />
          )}
          {isGM && <CarryKeys carry={carry} picked={(focus) => focusOn(focus, pickedToMove, movable)} />}
          {doorsOn && <DoorBadges map={map} doors={doorList} />}
          {tool === 'shape' && <Aim onAim={setAim} />}
          {shapeStart && tool === 'shape' && <Marker position={shapeStart} icon={cornerIcon} interactive={false} />}
          <Pings pings={pings.filter((p) => p.mapId === gmMapId)} />
          {fogCorner && <Marker position={fogCorner} icon={cornerIcon} interactive={false} />}
          {gridCorner && <Marker position={gridCorner} icon={cornerIcon} interactive={false} />}
        </MapContainer>
        {lifting.lifts.length > 0 && !agePicture && <LiftLayer {...lifting} ready={!!lifted.url} />}
        {seeShown && asPlayers && ownWorld && !building && <AsPlayersView map={map} onClose={() => setAsPlayers(false)} />}
        {isGM && <CarryBar carry={carry} ground={ground} />}
        {!phone && panel}
        {/* (put away while something is moved: it would lie over the very spots it may go to) */}
        {phone && !carriedId && sheet}
        {phone && allOpen && allTools}
        {sceneDialog}
        {isGM && asked && (
          <PlacePrompt
            worldId={worldId}
            map={map}
            entities={entities}
            maps={allMaps}
            pins={allPins.filter((p) => p.id !== asked.id)}
            startText={/^New /.test(asked.label) ? '' : asked.label}
            plain={asked.kind === 'point' ? 'Just a pin' : 'Leave it unlinked'}
            // a region, a realm or a line is asked what it is: a road is a place of its own, a realm someone's
            {...(asked.kind === 'point' ? {} : { title: 'What is this?', kind: asked.kind === 'line' ? lineLook(asked.line).noun : isRealm(asked) ? 'realm' : 'region' })}
            makeAs={isRealm(asked) ? 'faction' : 'location'}
            // a plain region can turn out to be a realm: a faction made or picked for it draws it as one
            orRealm={asked.kind === 'region' && !isRealm(asked) && !asked.pieceId}
            onClose={() => {
              setEditingPin(asked.id)
              setAsking(undefined)
              setAskingNew(undefined)
            }}
            // × on a pin just put down takes it off again (“Just a pin” keeps it); a region or line drawn
            // point by point is kept, as “Leave it unlinked” keeps it
            onCancel={
              asked.kind === 'point' && askingNew === asked.id
                ? () => {
                    setAsking(undefined)
                    setAskingNew(undefined)
                    select()
                    void db.pins.delete(asked.id)
                  }
                : undefined
            }
            onDone={async (choice) => {
              const id = asked.id
              setAsking(undefined)
              setAskingNew(undefined)
              const realm = choice.realm && asked.kind === 'region' && !isRealm(asked) && !asked.pieceId
              const link = pinLink(choice, realm && asked.label === 'New region' ? 'New realm' : asked.label)
              await db.pins.update(id, { ...link, ...(realm ? { line: 'border' as const, straight: true, ...(asked.category ? {} : { category: REALM_LAYER }), ...(link.label === undefined && asked.label === 'New region' ? { label: 'New realm' } : {}) } : {}) })
              // a map made just now is drawn straight away; the pin opens it from here on
              if (choice.drawn && choice.map) navigate(`${worldPath(worldId)}/maps/${choice.map.id}/draw`, { state: { fresh: true } })
              else setEditingPin(id)
            }}
          />
        )}
      </div>
      {showTime && <TimeBar worldId={worldId} calendar={calendar} range={timeRangeNow} t={t} isNow={!at} changes={timeChanges} events={timeEvents} onPick={pickDay} onPlaying={setPlaying} canEdit={!!ownWorld} />}
      {phone && <MapDock bar={isGM ? phoneBar.bar : phoneTools} all={isGM ? { open: allOpen, onAll: () => setAllOpen(!allOpen), onPicked: () => setAllOpen(false), toggle: phoneBar.toggle } : undefined} />}
    </div>
  )
}

const measureDot = L.divIcon({ className: '', html: '<div class="measure-dot"></div>', iconSize: [10, 10], iconAnchor: [5, 5] })

/** A pin's name: kept showing by it (when names are on), or on hover. */
function PinName({ label: name, on, center, here, secret }: { label: string; on: boolean; center?: boolean; here?: boolean; /** GM only: a lock before its name. */ secret?: boolean }) {
  const label = secret ? <><Ico as={Lock} /> {name}</> : name
  if (center) return on ? <Tooltip permanent direction="center" className={`pin-name${here ? ' here' : ''}`}>{label}</Tooltip> : <Tooltip sticky>{label}</Tooltip>
  return (
    <Tooltip direction="top" offset={[0, -34]} permanent={on} className={on ? `pin-name${here ? ' here' : ''}` : undefined}>
      {label}
    </Tooltip>
  )
}

/** A key number on a region or a linked piece, in its middle. */
function PinNumber({ n }: { n: number }) {
  return (
    <Tooltip permanent direction="center" className="pin-number" interactive={false}>
      {n}
    </Tooltip>
  )
}

/** The map's numbered key: number, name and one line; tap one to open it. GM-only entries never reach players. */
function MapKeyPanel({ entries, onPick, onClose, isGM, mapId, H }: { entries: KeyEntry[]; onPick: (pinId: string) => void; onClose: () => void; isGM: boolean; mapId: string; H: number }) {
  const { worldId } = useWorld()
  const words = useWords()
  return (
    <div className="map-key">
      <header>
        <h2>
          Key <Help topic="mapNumbers" />
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <ol className="map-key-list">
        {entries.map((k) => (
          <li key={k.pin.id}>
            <button type="button" className="link" onClick={() => onPick(k.pin.id)}>
              <b className="key-no">{k.n}</b> {k.title}
            </button>
            {isGM && k.pin.visibility === 'gm' && <span className="muted small"> ({words.hidden})</span>}
            {k.line && <div className="muted small">{k.line}</div>}
          </li>
        ))}
      </ol>
      {isGM && (
        <div className="row wrap">
          {canPrint() ? (
            <Link className="button" to={`${worldPath(worldId)}/print/m/${mapId}`}>
              Print the map and key
            </Link>
          ) : (
            <PrintElsewhere short />
          )}
          <button
            onClick={async () => {
              // No question: the note's Undo puts every pin's old number back.
              const before = new Map((await db.pins.where({ mapId }).toArray()).map((p) => [p.id, p.number]))
              await numberPins(mapId, H, true)
              toast('Every pin is numbered again, top to bottom and left to right, with what players can see first.', () =>
                db.transaction('rw', db.pins, async () => {
                  for (const [id, number] of before) await db.pins.update(id, { number })
                }),
              )
            }}
          >
            Number again
          </button>
        </div>
      )}
    </div>
  )
}

/** Hands the page the map itself (for sums that need its zoom), and marks the map while it is zooming (pins don't glide then). */
function MapHandle({ onMap }: { onMap: (map: L.Map | null) => void }) {
  const map = useMap()
  const tell = useRef(onMap)
  useEffect(() => {
    tell.current = onMap
  })
  useEffect(() => {
    tell.current(map)
    return () => tell.current(null)
  }, [map])
  useMapEvents({
    zoomstart: () => map.getContainer().classList.add('zooming'),
    zoomend: () => map.getContainer().classList.remove('zooming'),
  })
  return null
}

/** Tells the page whether the map is zoomed in far enough to show pin names. */
function ZoomWatcher({ bounds, onChange }: { bounds: L.LatLngBounds; onChange: (zoomedIn: boolean) => void }) {
  const map = useMap()
  const check = () => onChange(map.getZoom() >= map.getBoundsZoom(bounds) + NAMES_FROM)
  useMapEvents({ zoomend: check, resize: check })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(check, [])
  return null
}

const cornerIcon = L.divIcon({ className: '', html: '<div class="fog-corner"></div>', iconSize: [14, 14], iconAnchor: [7, 7] })

/** The fog as the GM sees it (see-through) or as players do (solid), drawn over the map. */
function FogLayer({ map, bounds, opacity }: { map: WorldMap; bounds: L.LatLngBounds; opacity: number }) {
  const [url, setUrl] = useState<string>()
  const shapes = map.fog?.shapes
  // by what they hold, not which copy of them this is (the map is read again on every change, the
  // players' picture's own bookkeeping included): drawn again only when the fog itself changes
  const shapesText = useMemo(() => JSON.stringify(shapes ?? []), [shapes])
  useEffect(() => {
    let gone = false
    let made: string | undefined
    fogOverlay(map, shapes ?? []).then((blob) => {
      if (gone) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      gone = true
      // The old picture stays up until the new one is ready, then goes.
      if (made) setTimeout(() => URL.revokeObjectURL(made!), 2000)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapesText, map.width, map.height])
  if (!url) return null
  return <ImageOverlay url={url} bounds={bounds} opacity={opacity} className="fog-layer" zIndex={60} />
}

/** A picture laid over the map, on the GM's own screen: over the map's own and under the fog, the dark and everything drawn on it. */
function PictureOver({ layer, solid, above, bounds }: { layer: PictureLayer; solid: number; above: number; bounds: L.LatLngBounds }) {
  const url = useAssetUrl(layer.imageId)
  return url ? <ImageOverlay url={url} bounds={bounds} opacity={solid} zIndex={1 + above} className="picture-over" /> : null
}

/** The GM's fog tools, the Fog part of What players see (src/mapToolbar.tsx): uncover or cover a box, a circle or a shape, and the big switches. */
function FogBar({
  map,
  tool,
  setTool,
  mode,
  setMode,
  size,
  setSize,
  corner,
  rooms,
  note,
  draft,
  onFinish,
  onUndoPoint,
}: {
  map: WorldMap
  tool: Tool
  setTool: (t: Tool) => void
  mode: 'reveal' | 'hide'
  setMode: (m: 'reveal' | 'hide') => void
  size: number
  setSize: (n: number) => void
  corner: boolean
  rooms: boolean
  note: string
  draft: number
  onFinish: () => void
  onUndoPoint: () => void
}) {
  const fog = map.fog
  const words = useWords()
  const setFog = (patch: Partial<NonNullable<WorldMap['fog']>>) => {
    fogChangedHere(map.id)
    return db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        m.fog = { on: true, shapes: [], ...m.fog, ...patch }
      })
  }
  const all = { id: 'all', mode: 'reveal' as const, points: [[0, 0], [0, map.width], [map.height, map.width], [map.height, 0]] as [number, number][] }
  const { ask, dialog } = useReview()
  // What Undo took off, for Redo (each step one shape, or the shapes made together, like a room or a
  // dragged trail); good only while nothing new has been added since.
  const [redo, setRedo] = useState<{ steps: FogShape[][]; after: string }>({ steps: [], after: '' })
  // (the cells Party's view uncovers are its own, not a step of the GM's: Undo and Redo leave them be)
  const own = fog?.shapes.filter((x) => !isSeen(x.id)) ?? []
  const lastId = own.at(-1)?.id ?? ''
  const canRedo = redo.steps.length > 0 && redo.after === lastId
  const undoShape = async () => {
    if (!own.length) return
    const last = own[own.length - 1]
    const group = last.id.includes(':') ? last.id.slice(0, last.id.indexOf(':') + 1) : undefined
    let n = own.length - 1
    while (group && n > 0 && own[n - 1].id.startsWith(group)) n--
    const keep = own.slice(0, n)
    const gone = new Set(own.slice(n).map((x) => x.id))
    await setFog({ shapes: fog!.shapes.filter((x) => !gone.has(x.id)) })
    setRedo({ steps: [...(canRedo ? redo.steps : []), own.slice(n)], after: keep.at(-1)?.id ?? '' })
  }
  const redoShape = async () => {
    if (!fog || !canRedo) return
    const step = redo.steps[redo.steps.length - 1]
    await setFog({ shapes: [...fog.shapes, ...step] })
    setRedo({ steps: redo.steps.slice(0, -1), after: step.at(-1)!.id })
  }
  const coverAll = async () => {
    if (!fog) return
    const was = fog.shapes
    await setFog({ shapes: [] })
    toast('The whole map is covered again.', () => {
      fogChangedHere(map.id)
      return db.maps
        .where('id')
        .equals(map.id)
        .modify((m) => {
          // (a shape put back that is there again already, a cell the party saw since, isn't put twice)
          const back = new Set(was.map((x) => x.id))
          if (m.fog) m.fog.shapes = [...was, ...m.fog.shapes.filter((x) => !back.has(x.id))]
        })
    })
  }
  const uncoverAll = async () => {
    // tokens standing under the fog come out with it, foes among them
    const under = (await db.pins.where({ mapId: map.id }).toArray()).filter((p) => p.token && p.visibility === 'players' && !pinRevealed(fog, p))
    const named = under.slice(0, 6).map((p) => `“${p.label || 'Token'}”`)
    const ok = await ask({
      title: 'Uncover the whole map?',
      see: [
        map.visibility === 'players' ? `All of “${map.name}”, at once` : words.building ? `All of “${map.name}”, once you make the map public (it’s private now)` : `All of “${map.name}”, once you reveal the map (it’s GM only now)`,
        words.building ? 'Every public pin on it' : 'Every pin you’ve revealed on it',
        ...(under.length ? [`${under.length === 1 ? 'A token' : `${under.length} tokens`} now under the fog: ${named.join(', ')}${under.length > named.length ? ` and ${under.length - named.length} more` : ''}`] : []),
      ],
      kept: [`Pins and anything marked ${words.hidden}`],
      confirm: 'Uncover all',
    })
    if (!ok || !fog) return
    const shape = { ...all, id: newId() }
    await setFog({ shapes: [...fog.shapes, shape] })
    toast('The whole map is uncovered.', () => {
      fogChangedHere(map.id)
      return db.maps
        .where('id')
        .equals(map.id)
        .modify((m) => {
          if (m.fog) m.fog.shapes = m.fog.shapes.filter((s) => s.id !== shape.id)
        })
    })
  }
  // Uncover and Cover work at once (MAPSPLAY-14): with no way of doing it picked yet, Circle comes with them. Lit only while a press on the map does it.
  const inHand = tool.startsWith('fog-')
  const ready = (next: 'reveal' | 'hide') => {
    setMode(next)
    if (!inHand) setTool('fog-circle')
  }
  return (
    <section className="see-part fog-bar">
      {dialog}
      <h3>
        Fog <Help topic="fog" />
      </h3>
      <label className="inline-check small">
        <input
          type="checkbox"
          checked={!!fog?.on}
          onChange={(e) => {
            const on = e.target.checked
            void (async () => {
              // the dark rides on the fog: switching the fog off shows players the whole picture, lights or not
              if (
                !on &&
                lit(fog) &&
                !(await sure({
                  title: 'Switch the fog off?',
                  note: `This map is ${fog.light.level}. Switching the fog off takes the dark away too, and ${words.building ? 'readers see' : 'players see'} the whole picture.`,
                  confirm: 'Switch the fog off',
                  danger: true,
                }))
              )
                return
              // (off: Party's view goes back to By hand too, and any foe it put out of sight is shown again)
              await (on ? setFog({ on: true }) : fogOff(map.id))
            })()
          }}
        />
        {words.building ? 'Readers see only what you uncover' : 'Players see only what you uncover'}
      </label>
      {fog?.on && (
        <>
          <span className="see-row">
            <span className="segmented">
              <button className={inHand && mode === 'reveal' ? 'on' : ''} aria-pressed={inHand && mode === 'reveal'} onClick={() => ready('reveal')}>
                <Ico as={Sun} /> Uncover
              </button>
              <button className={inHand && mode === 'hide' ? 'on' : ''} aria-pressed={inHand && mode === 'hide'} onClick={() => ready('hide')}>
                <Ico as={CloudFog} /> Cover
              </button>
            </span>
            <button disabled={!own.length} onClick={undoShape} title="Take back the last thing you uncovered or covered">
              <Ico as={ArrowCounterClockwise} /> Undo
            </button>
            <button disabled={!canRedo} onClick={redoShape} title="Put back what Undo took away">
              <Ico as={ArrowClockwise} /> Redo
            </button>
          </span>
          <span className="see-row">
            <span className="segmented">
              <button className={tool === 'fog-circle' ? 'on' : ''} aria-pressed={tool === 'fog-circle'} onClick={() => setTool(tool === 'fog-circle' ? 'select' : 'fog-circle')} title={forDevice('Click the map')}>
                <Ico as={Circle_} /> Circle
              </button>
              <button className={tool === 'fog-rect' ? 'on' : ''} aria-pressed={tool === 'fog-rect'} onClick={() => setTool(tool === 'fog-rect' ? 'select' : 'fog-rect')} title={forDevice('Click two corners')}>
                <Ico as={Rectangle} /> Box
              </button>
              <button className={tool === 'fog-shape' ? 'on' : ''} aria-pressed={tool === 'fog-shape'} onClick={() => setTool(tool === 'fog-shape' ? 'select' : 'fog-shape')} title={forDevice('Click points round the area')}>
                <Ico as={PolygonIcon} /> Shape
              </button>
              {rooms && (
                <button className={tool === 'fog-room' ? 'on' : ''} aria-pressed={tool === 'fog-room'} onClick={() => setTool(tool === 'fog-room' ? 'select' : 'fog-room')} title={forDevice('Click inside a room to uncover just that room (walls and closed doors stop it)')}>
                  <Ico as={DoorOpen} /> Room
                </button>
              )}
            </span>
            {rooms && <Help topic="fogRoom" keep />}
          </span>
          {tool === 'fog-circle' && (
            <span className="see-row">
              <label className="row small">
                Size
                <input type="range" min={0.01} max={0.25} step={0.01} value={size} onChange={(e) => setSize(Number(e.target.value))} />
              </label>
              <span className="muted small">{forDevice('Click')}, or drag to {mode === 'reveal' ? 'uncover' : 'cover'} a trail</span>
            </span>
          )}
          {tool === 'fog-room' && <span className="see-row muted small">{note || forDevice('Click inside a room')}</span>}
          {tool === 'fog-rect' && <span className="see-row muted small">{forDevice(corner ? 'Now click the opposite corner' : 'Click one corner')}</span>}
          {tool === 'fog-shape' && (
            <span className="see-row">
              <span className="muted small">{draft} points</span>
              <button className="primary" disabled={draft < 3} onClick={onFinish}>
                Finish
              </button>
              <button disabled={!draft} onClick={onUndoPoint}>
                Undo point
              </button>
            </span>
          )}
          <span className="see-row">
            <button onClick={uncoverAll}>Uncover all</button>
            <button onClick={coverAll}>Cover all</button>
            <button
              className="ghost small"
              onClick={async () => {
                const ok = await ask({ title: 'Remove the fog from this map?', note: `The map has no fog any more, and everything you uncovered is forgotten. ${liftWords(picturesOver(await db.worlds.get(map.worldId), map.id), words.building)}Undo puts it all back.`, confirm: 'Remove fog' })
                if (!ok) return
                setTool('select')
                const undo = await removeFog(map)
                toast('The fog is off this map.', undo)
              }}
            >
              Remove fog
            </button>
          </span>
          {!(fog.imageId && fog.renderedFrom) && <span className="see-row muted small">{words.building ? 'Preparing the readers’ picture…' : 'Preparing the players’ picture…'}</span>}
        </>
      )}
    </section>
  )
}

/**
 * A pin's icon. The same look is the same icon object every time, so a redraw of the map (a sync, the
 * clock, a note) doesn't hand Leaflet a new icon: taking a new icon makes it let go of a pin that is
 * being dragged, without a word, and the drag is lost.
 */
const PIN_ICONS = new Map<string, L.DivIcon>()
function pinIcon(p: Pin, entity: Entity | undefined, active: boolean, here = false, n?: number, away = false) {
  const glyph = n ? `<b class="pin-no">${Math.round(n)}</b>` : entity ? pinGlyph(entity) : p.childMapId ? '🗺️' : '📍'
  // The colour goes into HTML, so only a plain colour code is used (a synced or imported pin could hold anything).
  const c = /^#[0-9a-f]{3,8}$/i.test(p.color) ? p.color : COLORS[0]
  const html = `<div class="map-pin${active ? ' active' : ''}${here ? ' here' : ''}${p.visibility === 'gm' ? ' hidden-pin' : ''}${away ? ' away' : ''}" style="--c:${c}"><span>${glyph}</span></div>`
  let icon = PIN_ICONS.get(html)
  if (!icon) {
    if (PIN_ICONS.size > 2000) PIN_ICONS.clear()
    icon = L.divIcon({ className: '', html, iconSize: [30, 30], iconAnchor: [15, 36] })
    PIN_ICONS.set(html, icon)
  }
  return icon
}

/**
 * The fog circle under the pointer, at its size; dragging with the mouse strings circles along the way
 * (the map doesn't pan meanwhile). On a touch screen a tap still makes one circle.
 */
function FogBrush({ radius, mode, onStroke }: { radius: number; mode: 'reveal' | 'hide'; onStroke: (centres: [number, number][]) => void }) {
  const [at, setAt] = useState<[number, number]>()
  const [trail, setTrail] = useState<[number, number][]>([])
  const down = useRef<[number, number][]>(undefined)
  const map = useMapEvents({
    mousemove: (e) => {
      const p: [number, number] = [e.latlng.lat, e.latlng.lng]
      setAt(p)
      const pts = down.current
      if (!pts) return
      const last = pts[pts.length - 1]
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < radius * 0.5) return
      pts.push(p)
      setTrail([...pts])
    },
    mouseout: () => setAt(undefined),
    mousedown: (e) => {
      const ev = e.originalEvent as PointerEvent
      if (ev.button !== 0 || ev.pointerType === 'touch') return
      down.current = [[e.latlng.lat, e.latlng.lng]]
      map.dragging.disable()
    },
  })
  const stroke = useRef(onStroke)
  useEffect(() => {
    stroke.current = onStroke
  }, [onStroke])
  useEffect(() => {
    const up = () => {
      const pts = down.current
      if (!pts) return
      down.current = undefined
      map.dragging.enable()
      setTrail([])
      if (pts.length > 1) stroke.current(pts)
    }
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mouseup', up)
      map.dragging.enable()
    }
  }, [map])
  const colour = mode === 'reveal' ? 'var(--pick)' : 'var(--hide-mark)'
  return (
    <>
      {trail.map((p, i) => (
        <Circle key={i} center={p} radius={radius} interactive={false} pathOptions={{ stroke: false, fillColor: colour, fillOpacity: 0.25 }} />
      ))}
      {at && <Circle center={at} radius={radius} interactive={false} className="fog-brush" pathOptions={{ color: colour, weight: 1.5, dashArray: '5 4', fill: false }} />}
    </>
  )
}

/** Where the pointer is over the map, for a shape's preview. */
function Aim({ onAim }: { onAim: (at?: [number, number]) => void }) {
  useMapEvents({ mousemove: (e) => onAim([e.latlng.lat, e.latlng.lng]), mouseout: () => onAim(undefined) })
  return null
}

function ClickHandler({ onClick }: { onClick: (pos: [number, number]) => void }) {
  useMapEvents({ click: (e) => onClick([e.latlng.lat, e.latlng.lng]) })
  return null
}

/** Where a map was looking: what stood in its top left corner, and how near. */
type Look = { corner: L.LatLng; zoom: number }
const lookOf = (map: L.Map): Look => ({ corner: map.containerPointToLatLng([0, 0]), zoom: map.getZoom() })

/**
 * Brings a picked pin or token into view, only when it isn't in view already: what was clicked on the
 * map stays under the pointer. On a phone the pin's card comes up over the foot of the map, so there
 * the pin has to be in the top part. When the card closes, a map that slid for it goes back to where it
 * was (the owner's 7.1a, JOURNEYS-23), unless the person moved it themselves meanwhile; one that never
 * slid stays put, as it does when any other panel opens or closes beside it.
 */
function FocusPin({ pin }: { pin?: Pin }) {
  const map = useMap()
  const id = pin?.id
  // Where it was looking before it slid; let go as soon as the person moves the map (or presses Whole map).
  const before = useRef<Look>(undefined)
  const sliding = useRef(false)
  // Where it was looking when the pin was pressed: Leaflet itself nudges a pressed pin near the edge into
  // view (it takes the focus), before its card is here.
  const pressed = useRef<Look>(undefined)
  const theirs = () => {
    if (!sliding.current) before.current = undefined
  }
  useEffect(() => {
    const press = (e: Event) => {
      const onPin = e.target instanceof Element && map.getContainer().contains(e.target) && !e.target.closest('.leaflet-control-container')
      pressed.current = onPin ? lookOf(map) : undefined
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [map])
  useMapEvents({
    movestart: theirs,
    zoomstart: () => {
      pressed.current = undefined
      theirs()
    },
    dragstart: () => {
      pressed.current = undefined
      before.current = undefined
      sliding.current = false
    },
    moveend: () => {
      sliding.current = false
    },
  })
  useEffect(() => {
    if (!pin) {
      const was = before.current
      before.current = undefined
      if (!was) return
      // (the card is gone by now: reckon with the room it gave back)
      map.invalidateSize({ pan: false })
      const middle = map.unproject(map.project(was.corner, was.zoom).add(map.getSize().divideBy(2)), was.zoom)
      map.setView(middle, was.zoom, { animate: true })
      return
    }
    // (from one card straight to another: back to where it was before the first)
    const look = before.current ?? pressed.current ?? lookOf(map)
    pressed.current = undefined
    const slide = (go: () => void) => {
      // (a pan still under way ends first: its end is not the end of this one)
      map.stop()
      before.current = look
      sliding.current = true
      go()
    }
    // the panel may have just opened beside the map: reckon with the room left, without moving the map
    map.invalidateSize({ pan: false })
    const size = map.getSize()
    // (a phone on its side has the card down the right, src/mapSideways.css)
    const side = size.y < 500 && size.x > size.y ? Math.min(340, size.x * 0.5) : 0
    const phone = size.x < 800 && !side
    const lift = phone ? size.y * 0.22 : 0
    const edge = 24
    const room = L.bounds([edge, edge], [size.x - side - edge, (phone ? size.y * 0.56 : size.y) - edge])
    const seen = (p: L.LatLngExpression) => room.contains(map.latLngToContainerPoint(p))
    const at = pin.position ?? (pin.points?.length ? L.latLngBounds(pin.points).getCenter() : undefined)
    if (pin.position) {
      if (!seen(pin.position)) slide(() => map.panTo(map.unproject(map.project(pin.position!).add([side / 2, lift])), { animate: true }))
    } else if (pin.points?.length) {
      const box = L.latLngBounds(pin.points)
      if (seen(box.getNorthWest()) && seen(box.getSouthEast())) return
      if (lift && at) slide(() => map.panTo(map.unproject(map.project(at).add([0, lift])), { animate: true }))
      else slide(() => map.fitBounds(box, { maxZoom: map.getZoom(), animate: true }))
    }
    // Only re-focus when a different pin is selected, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, map])
  return null
}

/** What a player (or the GM) sees when clicking a pin: the place, what's there, and a way in. */
function PinDetails({
  pin,
  map,
  pins,
  entity,
  entities,
  maps,
  onClose,
  onEdit,
  moveIt,
  scenes = [],
  sessionName,
  fog,
  dates,
}: {
  pin: Pin
  map: WorldMap
  /** When it is on the map, in words ("Since 2981 AW"). */
  dates?: string
  /** The pins the reader can see on this map (a line says which two it runs between). */
  pins: Pin[]
  entity?: Entity
  /** The GM's Uncover and Cover again for a region on a fogged map. */
  fog?: ReactNode
  entities: Entity[]
  maps: WorldMap[]
  onClose: () => void
  /** The GM's way to the pin's own settings. */
  onEdit?: () => void
  /** The GM's Move: then a press where it goes. */
  moveIt?: ReactNode
  /** Scenes of the session in hand that happen here (GM only). */
  scenes?: { id: string; text: string; start: () => void }[]
  sessionName?: string
}) {
  const { worldId } = useWorld()
  const { isGM } = useViewMode()
  const inside = entity ? entities.filter((e) => e.parentId === entity.id) : []
  const childMap = maps.find((m) => m.id === pin.childMapId) ?? (entity ? maps.find((m) => m.locationId === entity.id) : undefined)
  const groups = ENTITY_TYPES.map((t) => [t, inside.filter((x) => x.type === t)] as const).filter(([, xs]) => xs.length)
  const byId = new Map(entities.map((e) => [e.id, e]))
  // A line: where it runs between (only pins this reader can see are named) and how long it is.
  const run = pin.kind === 'line' ? [lineEnds(map, pin, pins, (p) => p.label || (p.entityId ? byId.get(p.entityId)?.name : undefined)), lineLength(map, pin)].filter(Boolean).join('. ') : ''
  return (
    <div className="pin-details">
      <header>
        <h2>
          {pin.number ? <b className="key-no">{pin.number}</b> : null} {pin.label || entity?.name}
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <div className="row wrap pin-tags">
        <PinRevealBadge pin={pin} entities={entities} />
        {pin.kind === 'line' && <span className="tag">{lineLook(pin.line).label}</span>}
        {isRealm(pin) && <span className="tag">Realm</span>}
        {pin.category && <span className="tag">{pin.category}</span>}
      </div>
      {run && <p className="muted pin-run">{run}.</p>}
      {dates && <p className="muted pin-run pin-dates">{dates}.</p>}
      {entity?.status && <StatusBadge entity={entity} />}
      {entity?.summary && <p className="lead">{entity.summary}</p>}
      {pin.note && <Markdown text={pin.note} entities={entities} worldId={worldId} showSecrets={isGM} />}
      {scenes.map((x) => (
        <p key={x.id} className="pin-scene row wrap">
          <span>
            <b>Scene:</b> {x.text}
            {sessionName && <span className="muted small"> · {sessionName}</span>}
          </span>
          <button className="small" onClick={x.start} title="Start this scene at the Lectern: place, read-aloud text, who’s here, the fight">
            <Ico as={Play} /> Start
          </button>
        </p>
      ))}
      <div className="row wrap">
        {entity && (
          <Link className={`button ${childMap ? '' : 'primary'}`} to={`${pagePath(worldId, entity.id)}`}>
            Open page
          </Link>
        )}
        {childMap && (
          <Link className="button primary" to={`${worldPath(worldId)}/maps/${childMap.id}`}>
            Enter {childMap.name} →
          </Link>
        )}
        {fog}
        {onEdit && (
          <button onClick={onEdit}>
            <Ico as={PencilSimple} /> Edit {pin.pieceId ? 'this place' : thingWord(pin)}
          </button>
        )}
        {moveIt}
      </div>
      {groups.map(([t, xs]) => (
        <section key={t}>
          <h3>
            <TypeIcon type={t} /> {kindLabel(t, worldId).many}
          </h3>
          <ul className="entity-list">
            {xs.map((x) => (
              <li key={x.id}>
                <Link to={`${pagePath(worldId, x.id)}`}>{x.name}</Link> <VisibilityBadge value={x.visibility} />
                {x.summary && <div className="muted small">{x.summary}</div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * "Uncover" and "Cover again" on a region of a fogged map: the region's own outline goes into the fog,
 * so a room or district drawn once can be opened for the players with one press. Undo takes it back.
 */
function RegionFog({ map, pin }: { map: WorldMap; pin: Pin }) {
  const points = pin.points ?? []
  const { building } = useWords()
  const shown = pinRevealed(map.fog, pin)
  const put = async (mode: FogShape['mode']) => {
    const shape: FogShape = { id: newId(), mode, points }
    fogChangedHere(map.id)
    await db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        m.fog = { on: true, ...m.fog, shapes: [...(m.fog?.shapes ?? []), shape] }
      })
    toast(mode === 'reveal' ? `${building ? 'Readers' : 'Players'} now see “${pin.label || 'this region'}”.` : `“${pin.label || 'This region'}” is covered again.`, () => {
      fogChangedHere(map.id)
      return db.maps
        .where('id')
        .equals(map.id)
        .modify((m) => {
          if (m.fog) m.fog.shapes = m.fog.shapes.filter((s) => s.id !== shape.id)
        })
    })
  }
  return (
    <>
      <button className={shown ? '' : 'primary'} onClick={() => put('reveal')} title={`Lift the fog from this region for ${building ? 'readers' : 'the players'}`}>
        <Ico as={Sun} /> Uncover
      </button>
      {shown && (
        <button onClick={() => put('hide')} title="Put the fog back over this region">
          <Ico as={CloudFog} /> Cover again
        </button>
      )}
    </>
  )
}

/** Layers offered before the GM has named any of their own. */
const LAYER_IDEAS = ['Places', 'Roads', 'Rivers', 'Realms', 'Borders', 'Quest sites', 'Danger', 'Shops', 'Taverns', 'Rumours', 'Treasure']

/** What a pin is called in a sentence: a pin, a region, a realm or a line. */
/** On a pin's panel: who a GM-only pin was shown to (the GM), or that it was shown to this player alone. */
function PinRevealBadge({ pin, entities }: { pin: Pin; entities: Entity[] }) {
  const { isGM } = useViewMode()
  const { world } = useWorld()
  const players = useWorldPlayers(isGM && pin.revealedTo?.length && pin.visibility === 'gm' ? world : undefined, entities)
  if (!isGM)
    return pin.secretForYou ? (
      <span className="badge for-you" title="Your GM showed this to you, not the whole table">
        <Ico as={EyeClosed} /> Only you see this
      </span>
    ) : null
  if (pin.visibility !== 'gm' || !pin.revealedTo?.length) return null
  const shown = players.filter((p) => pin.revealedTo!.includes(p.userId)).map((p) => p.name)
  return (
    <span className="badge reveal" title="GM only, but these players see it">
      <Ico as={EyeClosed} /> Shown to {shown.length ? shown.join(', ') : `${pin.revealedTo.length} player${pin.revealedTo.length > 1 ? 's' : ''}`}
    </span>
  )
}

/** The party marker's own panel: what it is, who sees it, and taking it off the map. */
function PartyPanel({ pin, map, moveIt, onClose }: { pin: Pin; map: WorldMap; moveIt?: ReactNode; onClose: () => void }) {
  const { isGM } = useViewMode()
  const players = pin.visibility === 'players'
  return (
    <div className="pin-details party-panel">
      <header>
        <h2>
          <Ico as={Flag} /> {isGM ? PARTY_LABEL : 'You are here'}
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {isGM ? (
        <>
          <p className="muted">
            Where the party is on this map. Drag the marker to move it, or press <b>Party</b> and {forDevice('click')} the map. A trip planned here that arrives moves it too. <Help topic="partyMarker" />
          </p>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={players}
              onChange={async (e) => {
                const was = pin.visibility
                // Read before the save: after it, the box may have been put back (CAMPAIGN-1).
                const show = e.target.checked
                await db.pins.update(pin.id, { visibility: show ? 'players' : 'gm' })
                toast(show ? 'Players see the party marker.' : 'The party marker is GM only.', () => db.pins.update(pin.id, { visibility: was }))
              }}
            />{' '}
            Players see it
          </label>
          {players && map.visibility !== 'players' && <p className="muted small">This map is GM only, so players see the marker once the map is revealed.</p>}
          {players && map.fog?.on && !pinRevealed(map.fog, pin) && <p className="muted small">It stands under the fog, so players won’t see it until you uncover that spot.</p>}
          <div className="row spread">
            <button
              className="danger"
              onClick={async () => {
                const gone = await binPin(pin.id)
                onClose()
                if (gone) deletedNote('The party marker is off the map.', gone.bin)
              }}
            >
              Take it off the map
            </button>
            {moveIt}
            <button className="primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <p className="muted">Your GM keeps this marker where the party is.</p>
      )}
    </div>
  )
}

const thingWord = (pin: Pin) => (pin.kind === 'line' ? 'line' : isRealm(pin) ? 'realm' : pin.kind === 'region' ? 'region' : 'pin')

function PinEditor({
  pin,
  entities,
  maps,
  layers,
  times,
  onClose,
  onDone,
  reshaping,
  onReshape,
  onPutBack,
  onKind,
  map,
  joins,
  onJoins,
}: {
  pin: Pin
  /** “Join to pins” (a bend dragged close to a pin goes onto it), and the way to change it. */
  joins: boolean
  onJoins: (on: boolean) => void
  /** The map the pin is on. */
  map: WorldMap
  entities: Entity[]
  maps: WorldMap[]
  /** The map's layers, to pick from. */
  layers: string[]
  /** "Through time": when it is on the map, and its moves. */
  times: ReactNode
  onClose: () => void
  onDone: () => void
  /** Its bends are showing as dots to drag. */
  reshaping: boolean
  onReshape: (on: boolean) => void
  /** Back to the shape it had when reshaping began (once it has changed). */
  onPutBack?: () => void
  /** The kind of line picked, so the next line drawn starts as the same. */
  onKind: (kind: LineKind) => void
}) {
  const building = useWords().building
  const { worldId, world } = useWorld()
  const calendar = world?.calendar
  const words = useWords()
  const update = (patch: Partial<Pin>) => db.pins.update(pin.id, patch)
  const entity = entities.find((e) => e.id === pin.entityId)
  // “What is here?” opening when a pin goes down: once switched off there, it is switched back on here.
  // (read on every draw: the box's own tick can switch it off while this editor is open)
  const [, redraw] = useState(0)
  const asking = askOnPlace()
  const navigate = useNavigate()
  const [drawing, setDrawing] = useState(false)
  // the map it opens: one picked here, or the map that shows the linked place
  const opens = maps.find((m) => m.id === pin.childMapId) ?? (entity ? maps.find((m) => m.locationId === entity.id) : undefined)
  const word = thingWord(pin)
  const look = lineLook(pin.line)
  // Picking another kind of line changes what still is as the old kind set it: its starting name, colour and layer.
  const setKind = (kind: LineKind) => {
    const next = lineLook(kind)
    onKind(kind)
    return update({
      line: kind,
      ...(pin.color === look.colour ? { color: next.colour } : {}),
      ...(pin.label === `New ${look.noun}` ? { label: `New ${next.noun}` } : {}),
      ...(pin.category === look.layer ? { category: next.layer } : {}),
    })
  }
  // A region becomes a realm (and back): a realm goes on the Realms layer unless it has a layer already.
  const setRealm = (on: boolean) =>
    // (a new realm's outline is straight, as the region was drawn; one that was a realm before keeps the border it had)
    update({ line: on ? 'border' : undefined, straight: on ? (pin.straight ?? true) : !!pin.straight, ...(on && !pin.category ? { category: REALM_LAYER } : {}), ...(!on && pin.category === REALM_LAYER ? { category: undefined } : {}), ...(on && pin.label === 'New region' ? { label: 'New realm' } : {}) })

  return (
    <div className="form pin-editor">
      <header>
        <h2>Edit {pin.pieceId ? 'this place' : word}</h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <label>
        Label
        <DraftText value={pin.label} onCommit={(label) => update({ label })} />
      </label>
      {pin.pieceId && <p className="muted small">A piece drawn on this map. Move, turn or remove it in the map builder.</p>}
      {pin.kind === 'line' && (
        <div className="line-kinds">
          <span className="small">
            Kind of line <Help topic="mapLines" />
          </span>
          <div className="segmented" role="group" aria-label="Kind of line">
            {LINE_KINDS.map((k) => (
              <button key={k.kind} type="button" className={look.kind === k.kind ? 'on' : ''} aria-pressed={look.kind === k.kind} onClick={() => void setKind(k.kind)}>
                {k.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {pin.kind === 'region' && !pin.pieceId && (
        <label className="inline-check">
          <input type="checkbox" checked={isRealm(pin)} onChange={(e) => void setRealm(e.target.checked)} /> Draw it as a realm <Help topic="mapRealm" />
        </label>
      )}
      {(pin.kind === 'line' || isRealm(pin)) && !pin.pieceId && (
        <div className="line-kinds">
          <span className="small">
            {pin.kind === 'line' ? 'Width' : 'Width of its outline'} <Help topic="lineWidth" keep />
          </span>
          <div className="segmented" role="group" aria-label="Width">
            {LINE_WIDTHS.map((w) => (
              <button key={w.label} type="button" className={widthOf(pin) === w.times ? 'on' : ''} aria-pressed={widthOf(pin) === w.times} onClick={() => void update({ width: w.times === 1 ? undefined : w.times })}>
                {w.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {isRealm(pin) && !pin.pieceId && (
        <div className="line-kinds">
          <span className="small">
            Border <Help topic="realmBorder" />
          </span>
          <div className="segmented" role="group" aria-label="Border">
            {[true, false].map((straight) => (
              <button key={String(straight)} type="button" className={!!pin.straight === straight ? 'on' : ''} aria-pressed={!!pin.straight === straight} onClick={() => void update({ straight })}>
                {straight ? 'Straight' : 'Curved'}
              </button>
            ))}
          </div>
        </div>
      )}
      {pin.kind !== 'point' && !pin.pieceId && (
        <div className="row wrap reshape-row">
          <button type="button" className={reshaping ? 'on' : ''} aria-pressed={reshaping} onClick={() => onReshape(!reshaping)}>
            <Ico as={LineSegments} /> {reshaping ? 'Done reshaping' : 'Reshape'}
          </button>
          {onPutBack && (
            <button type="button" className="small" onClick={onPutBack}>
              Put it back
            </button>
          )}
          {reshaping && pin.kind === 'line' && (
            <label className="inline-check small join-pins" title="A bend dragged close to a pin goes onto the pin">
              <input type="checkbox" checked={joins} onChange={(e) => onJoins(e.target.checked)} /> Join to pins
            </label>
          )}
          {reshaping && <span className="muted small">{forDevice('Drag a dot to move a bend. Click a small dot to add one, a big dot to take it out.')}{onTouch() ? '' : ' The arrow keys move the dot in focus.'}</span>}
        </div>
      )}
      <div className="row wrap">
        <VisibilityControl
          compact
          fact
          value={pin.visibility}
          // (shown to everyone now: who it was shown to before is let go, as a page does)
          onChange={(v) => update({ visibility: v, ...(v === 'players' ? { revealedTo: undefined } : {}) })}
          name={`the ${word} “${pin.label || entity?.name || 'Pin'}”`}
          see={[
            pin.kind === 'line' ? 'The line and its name, the whole way it runs' : `The ${word} and its name, where it sits on the map`,
            ...(pin.category ? [`The name of its layer, “${pin.category}”`] : []),
            ...(hasTime(pin) ? [`Its dates up to today in the ${words.building ? 'world' : 'game'}: when it appeared, when it was gone, where it has stood. A date still to come reaches them when its day comes`] : []),
            ...(pin.note.trim() ? [`Its note (not any ${words.building ? 'private' : 'GM-only'} passage in it)`] : []),
            ...(entity ? [entity.visibility === 'players' ? `A link to “${entity.name}”` : `Not the page “${entity.name}”: that’s still ${words.building ? 'private' : 'GM only'}`] : []),
          ]}
          kept={[...(fogNote(pin) ?? []), ...(keptBack(pin, calendar).marked ? [`The dates and later ${pin.kind === 'point' ? 'spots' : 'shapes'} you marked ${words.building ? 'Private' : 'GM only'} under “Through time”`] : [])]}
        />
        <div className="swatches" hidden={!!pin.pieceId}>
          {COLORS.map((c, i) => (
            <button key={c} className={`swatch ${c === pin.color ? 'on' : ''}`} aria-pressed={c === pin.color} style={{ background: c }} onClick={() => update({ color: c })} aria-label={`Colour: ${PIN_COLOUR_NAMES[i]}`} />
          ))}
        </div>
      </div>
      {/* One player only: a GM-only pin shown to the players ticked here, as a page can be. */}
      {pin.visibility === 'gm' && !words.building && !pin.pieceId && world && (
        <div className="pin-reveal-to">
          <RevealToPicker topic="pinRevealTo" world={world} entities={entities} value={pin.revealedTo ?? []} onChange={(ids) => void update({ revealedTo: ids.length ? ids : undefined })} />
          {!!pin.revealedTo?.length && (
            <p className="muted small">
              {map.visibility !== 'players' ? 'This map is GM only, so they get the pin once the map is revealed. ' : ''}
              {map.fog?.on && !pinRevealed(map.fog, pin) ? 'It is under the fog, so they get it once you uncover it. ' : ''}
              It stays off a map you show the whole table (Show this map (live)) and off the table screen.
            </p>
          )}
        </div>
      )}
      {/* One way to link a page (17f): the shared page picker, which finds a page or makes one from a new name. */}
      <div className="pin-link">
        <span className="small">Linked page</span>
        <PagePicker
          entities={entities.filter((e) => e.type !== 'table' || e.id === pin.entityId)}
          value={pin.entityId ?? ''}
          label="Linked page"
          placeholder="Find a page, or type a new name"
          onPick={(id, made?: Entity) => {
            // (a page just made in the picker isn't in the list yet: it comes as `made`)
            const picked = made ?? entities.find((e) => e.id === id)
            // (a plain “New …” label gives way to the page's name, as What is here? does; never a GM-only page's name on a pin players can read)
            const safe = !!picked && (picked.visibility === 'players' || (pin.visibility === 'gm' && !pin.revealedTo?.length))
            void update({ entityId: id || undefined, ...(picked && safe && (!pin.label || pin.label.startsWith('New ')) ? { label: picked.name } : {}) })
          }}
        />
        {!asking && !pin.pieceId && (
          <label className="inline-check small">
            <input
              type="checkbox"
              checked={asking}
              onChange={(e) => {
                setAskOnPlace(e.target.checked)
                redraw((n) => n + 1)
              }}
            />{' '}
            Ask what a new pin stands for when it goes down
          </label>
        )}
      </div>
      {entity && (
        <Link className="small" to={pagePath(worldId, entity.id)}>
          Open “{entity.name}”
        </Link>
      )}
      <label>
        <span>
          Layer <Help topic="pinLayers" />
        </span>
        <DraftText value={pin.category ?? ''} aria-label="Layer" list={`pin-layers-${pin.id}`} placeholder={building ? 'e.g. Roads, Realms, Trade' : 'e.g. Roads, Realms, Quests'} onCommit={(v) => update({ category: v.trim().slice(0, 60) || undefined })} saveOn="leave" />
        <datalist id={`pin-layers-${pin.id}`}>
          {[...new Set([...layers, ...LAYER_IDEAS])].map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {pin.visibility === 'players' && pin.category && <small className="muted">{words.building ? 'Readers' : 'Players'} see this layer’s name.</small>}
      </label>
      {!pin.pieceId && times}
      <label>
        Opens map
        <select value={pin.childMapId ?? ''} onChange={(e) => update({ childMapId: e.target.value || undefined })}>
          <option value="">(none)</option>
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {!opens && !pin.pieceId && (
        <button type="button" className="draw-its-map" onClick={() => setDrawing(true)}>
          <Ico as={PencilSimple} /> Draw its map
        </button>
      )}
      {drawing && (
        <NewDrawnMap
          worldId={worldId}
          startName={entity?.name ?? (/^New /.test(pin.label) ? '' : pin.label)}
          startAs={mapKindUnder(map)}
          locationId={entity && isPlace(entity) ? entity.id : undefined}
          lede={`A map of what this ${word} stands for. It opens from the ${word} on “${map.name}”${entity && isPlace(entity) ? ' and from the place’s page' : ''}.`}
          onClose={() => setDrawing(false)}
          onCreated={async (id) => {
            await update({ childMapId: id })
            navigate(`${worldPath(worldId)}/maps/${id}/draw`, { state: { fresh: true } })
          }}
        />
      )}
      <div className="pin-note">
        <div className="label">Note</div>
        <TextEditor worldId={pin.worldId} label="Note" rows={4} value={pin.note} onChange={(v) => update({ note: v })} placeholder="Shown when the pin is opened. Type @ or [[ to link a page." />
      </div>
      <SecretNamesWarning worldId={pin.worldId} texts={[pin.note]} show={pin.visibility === 'players'} />
      <div className="row spread">
        <button
          className="danger"
          onClick={async () => {
            // Gone at once, with Undo; Recently deleted keeps it for a month, to go back on the same spot.
            const gone = await binPin(pin.id)
            onClose()
            if (gone) deletedNote(`${word[0].toUpperCase()}${word.slice(1)} “${gone.name}” deleted.`, gone.bin)
          }}
        >
          Delete
        </button>
        <button className="primary" onClick={onDone}>
          <Ico as={Eye} /> Done
        </button>
      </div>
    </div>
  )
}

function MapSettings({ map, world, entities, onClose, onDeleted, onMarkSquare, onExplore }: { map: WorldMap; /** The owner's own world: earlier pictures are theirs to set. */ world?: World; entities: Entity[]; onClose: () => void; onDeleted: () => void; onMarkSquare: () => void; /** Hexes' “Start exploring”: the Hexes tool, settings closed. */ onExplore: () => void }) {
  const words = useWords()
  const update = (patch: Partial<WorldMap>) => db.maps.update(map.id, patch)
  return (
    <div className="form">
      <header>
        <h2>Map settings</h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <label>
        Name
        {/* A blank name is refused: the map keeps the one it had. */}
        <DraftText value={map.name} onCommit={(name) => name.trim() && update({ name: name.trim() })} required />
      </label>
      <MapVisibility map={map} />
      <label>
        This map shows
        <select value={map.locationId ?? ''} onChange={(e) => update({ locationId: e.target.value || undefined })}>
          <option value="">(no place)</option>
          {entities
            .filter((e) => e.type === 'location')
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
        <small className="muted">A pin linked to that place gets an “Enter” button that opens this map.</small>
      </label>
      {/* A drawn map has its own squares; on any other, squares set the scale (5 ft each). */}
      {(!map.drawing || !!underlayOf(map)) && <SquaresSetting map={map} onMark={onMarkSquare} />}
      <TakeDrawingOff map={map} />
      <HexesSetting map={map} crawl={world?.gmScreen?.hexcrawl?.[map.id]} onExplore={world ? onExplore : undefined} />
      {!map.grid && <ScaleSetting map={map} />}
      <label className="inline-check">
        <input
          type="checkbox"
          checked={!!map.numbers}
          onChange={async (e) => {
            const on = e.target.checked
            await update({ numbers: on || undefined })
            if (on) await numberPins(map.id, map.height)
          }}
        />{' '}
        Number the pins, with a key <Help topic="mapNumbers" />
      </label>
      <small className="muted">For dungeons and towns: each pin and linked piece gets a number on the map, and Key lists them. {words.building ? 'Readers see only the public ones.' : 'Players see only the ones they can see.'}</small>
      {world && <AgesSetting world={world} map={map} entities={entities} />}
      <DeleteMapButton map={map} onDeleted={onDeleted} />
    </div>
  )
}

/** Under the fog: a pin only reaches players once its spot is uncovered; a line or a region comes whole once any bend of it is. */
const fogNote = (pin: Pin) =>
  pin.visibility !== 'gm'
    ? []
    : pin.kind === 'line'
      ? ['If the map has fog, the line shows only once one of its bends is uncovered (then all of it shows, the stretch still under the fog too)']
      : ['If the map has fog, the pin shows only once its spot is uncovered', ...(pin.stages?.length ? ['On a map with fog, it is the spot it starts at that has to be uncovered; its later spots come with it'] : [])]

/** The map's own visibility control, with what players get: the picture (fogged, or without GM-only pieces) and the revealed pins. */
function MapVisibility({ map, compact }: { map: WorldMap; compact?: boolean }) {
  const all = useLiveQuery(() => db.pins.where({ mapId: map.id }).toArray(), [map.id]) ?? []
  // (tokens counted as tokens, not as pins: JOURNEYS-17)
  const pins = all.filter((p) => !p.token && !p.picture)
  const tokens = all.filter((p) => p.token)
  const earlier = map.fog?.on ? 0 : all.filter((p) => p.picture && p.visibility === 'players' && !p.lift).length
  const shown = pins.filter((p) => p.visibility === 'players').length
  const { world } = useWorld()
  // (under the fog a token players may see still waits for its ground: only those standing in the open are counted, MAPSPLAY-11)
  const mayBeSeen = tokens.filter((p) => p.visibility === 'players')
  const shownTokens = map.fog?.on ? mayBeSeen.filter((p) => pinRevealed(map.fog, p)).length : mayBeSeen.length
  const words = useWords()
  const layers = pictureWords(map, picturesOver(world, map.id), !!map.drawing && hasSecrets(map.drawing), words.hidden)
  const keptPins = (n: number, other = '') => (n ? [`${n} ${other}${words.building ? 'private' : 'GM-only'} ${n === 1 ? 'pin' : 'pins'}`] : [])
  const keptTokens = tokens.length - shownTokens ? [`${tokens.length - shownTokens} hidden ${tokens.length - shownTokens === 1 ? 'token' : 'tokens'}${mayBeSeen.length > shownTokens ? ' (those under the fog too)' : ''}`] : []
  return (
    <VisibilityControl
      value={map.visibility}
      compact={compact}
      // “Also show the 3 pins of pages players can already see” (7.2a)
      also={async () => {
        const more = await pinsWithMap(map.id, words.building)
        return more && { ...more, kept: [...keptPins(pins.length - shown - more.count, 'other '), ...keptTokens, ...(layers?.kept ?? [])] }
      }}
      onChange={(v) => db.maps.update(map.id, { visibility: v })}
      name={`the map “${map.name}”`}
      see={[
        layers?.see ?? (map.fog?.on ? 'The picture, under the fog: only what you’ve uncovered' : map.playerImageId ? `The picture, without the pieces you marked ${words.hidden}` : 'The whole picture'),
        `${shown} ${words.building ? 'public' : 'revealed'} ${shown === 1 ? 'pin' : 'pins'}${map.fog?.on ? ' (those you’ve uncovered)' : ''}`,
        ...(earlier ? [`${earlier} earlier ${earlier === 1 ? 'picture' : 'pictures'} you’ve ${words.building ? 'made public' : 'shown them'}, with ${earlier === 1 ? 'its date' : 'their dates'}`] : []),
        ...(tokens.length ? [`${shownTokens} ${shownTokens === 1 ? 'token' : 'tokens'} they can see${map.fog?.on ? ' (those on uncovered ground)' : ''}`] : []),
      ]}
      kept={[...keptPins(pins.length - shown), ...keptTokens, ...(layers?.kept ?? [])]}
    />
  )
}

/** The Draw bar's Undo, Wipe mine and Wipe drawings: they alone hear how many lines there are (useLineCounts), not the whole map screen. */
function GmLineButtons({ source, mapId, by }: { source: string; mapId: string; by: MarkBy }) {
  const { lastMarker, mine } = useLineCounts(source, mapId, by)
  return (
    <>
      <button type="button" onClick={() => lastMarker && void wipeStrokes(source, by, { ids: [lastMarker], mapId })} disabled={!lastMarker} title="Take off your last marker line">
        <Ico as={ArrowCounterClockwise} /> Undo
      </button>
      <button type="button" onClick={() => void wipeStrokes(source, by, { mine: true, mapId })} disabled={!mine} title="Take off every line you drew">
        Wipe mine
      </button>
      <WipeDrawingsButton source={source} mapId={mapId} by={by} />
    </>
  )
}

/** "Wipe drawings": every line on the map being shown, players' too (the Draw bar, and More in the Tokens panel with the players' switches). */
function WipeDrawingsButton({ source, mapId, by, small }: { source: string; mapId: string; by: MarkBy; small?: boolean }) {
  const { any } = useLineCounts(source, mapId, by)
  return (
    <button type="button" className={small ? 'small' : undefined} onClick={() => void wipeStrokes(source, by, { all: true, mapId })} disabled={!any} title={small ? 'Take off every line drawn on this map, players’ too' : 'Take off every line on this map, players’ too'}>
      Wipe drawings
    </button>
  )
}
