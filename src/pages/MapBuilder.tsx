import { useLiveQuery } from 'dexie-react-hooks'
import { Help } from '../help'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { DraftText, Empty } from '../components'
import { VisibilityControl } from '../reveal'
import { toast } from '../undo'
import { ExportMap } from '../ExportMap'
import { keepBeforeChange, keepMapVersion, MapVersions, restorePiecePins } from '../mapVersions'
import { db, newId, type Entity, type PackPiece, type Pin, type WorldMap } from '../db'
import { useVisibleEntities, useWorld } from '../hooks'
import { renderPlayerFog } from '../fog'
import {
  CITY_GRID,
  forPlayers,
  fromAbove,
  gmOnly,
  GROUNDS,
  hasSecrets,
  isPackGround,
  layerOf,
  LINE_STYLES,
  pathFor,
  simplify,
  STAMPS,
  TERRAINS,
  toClassic,
  type Biome,
  type Drawing,
  type GroundId,
  type GroundStroke,
  type LabelFont,
  type LandStroke,
  type LayerId,
  type LineStyle,
  type Look,
  type Point,
  type RoomStroke,
  type Scene,
  type Shape,
  type StampKind,
  type Terrain,
} from '../mapDrawing'
import { ASSET_GROUPS, Atlas, assetNamesIn, BATTLE_GROUPS, CITY_GROUPS } from '../mapArt/atlas'
import { changedParts, eachOnce, onlyNewer, shareOf } from '../mapArt/parts'
import { HitLayer } from '../mapArt/hits'
import { newMarks, Waiting } from '../mapArt/waiting'
import { ensurePackArt, isPackAsset } from '../packs/art'
import { underlayPicture } from '../mapArt/underlay'
import { drawsOverItself } from '../drawOnPicture'
import { withShownPictures } from '../pictureLayers'
import { ConditionPicker, PackPicker } from '../packs/PackPicker'
import { groundName, KitPicker, loadKit, useKits } from '../packs/Kits'
import { laidGround, markFits, tileKey, tileMark, tileSet, tileValue, type TileMark } from '../packs/tiles'
import { kitOf } from '../packs/art'
import { BUILTIN_PACK, loadBuiltinPack, packFetch } from '../packs/builtin'
import { PackTrouble } from '../packs/PackTrouble'
import { worldPacks } from '../packs/store'
import { canTurn, classicBlob, drawPiece, drawPiecesAlone, floorTest, FONTS, labelBox, landTest, loadMapFonts, LOOKS, pieceOutline, playersCopy, renderClassicSoon, renderParts, riverWidth, roomTest, secretFloorTest, streetWidth, styleFor, tintOf, townWallHalf, type Part } from '../mapArt/classic'
import { asGroup, copiesOf, GROUPS_MOST, groupOnto, groupsOf, isOn, saveGroups, shiftThings, turnThings, type PieceGroup } from '../mapPicks'
import { LabelInk, layersFor, OwnColours, PickedPanel, SelectOptions } from '../mapBuilderExtras'
import { BuilderMenuButton } from '../builderWide'
import { BendBar, BendDots, LinesList, useBending, useFirstDot } from '../bendLine'
import { DrawBar } from '../drawBar'
import { groundColour } from '../mapArt/ground'
import { useViewMode } from '../viewMode'
import { worldPath } from '../paths'
import { PlacePrompt, type PlaceChoice } from '../placePrompt'
import { askOnPlace, pinLink } from '../placeLink'
import { PagePicker } from '../PagePicker'
import { forDevice, onTouch } from '../onPhone'
import { useWords } from '../building'
import { Ico } from '../icons'
import { CaretDown, CaretUp, CastleTurret, ClockCounterClockwise, Cursor, DiceFive, DotsThreeOutline, StackSimple, Eraser, Hand, House, Mountains, PaintBrush, PaintBrushBroad, PencilLine, Polygon as PolygonIcon, TextT, Tree, Wall, Waves, type Icon as PhosphorIcon } from '@phosphor-icons/react'
import { askFirst } from '../review'

type Tool = 'select' | 'hand' | 'land' | 'coast' | 'room' | 'line' | 'tiles' | 'stamp' | 'label' | 'erase'

interface ToolDef {
  id: Tool
  icon: PhosphorIcon
  label: string
  hint: string
}
/** One key for each tool, as in other map and drawing programs (R is taken: it turns the selected piece). */
const TOOL_KEYS: Record<Tool, string> = { select: 'V', hand: 'H', land: 'B', coast: 'C', room: 'D', line: 'L', tiles: 'W', stamp: 'P', label: 'T', erase: 'E' }

const WORLD_TOOLS: ToolDef[] = [
  { id: 'select', icon: Cursor, label: 'Select', hint: 'Click a piece, line, label or painted stroke to edit it, drag to move it' },
  { id: 'hand', icon: Hand, label: 'Pan', hint: 'Drag to move around. Scroll, pinch or use + and − to zoom' },
  { id: 'land', icon: PaintBrushBroad, label: 'Land', hint: 'Drag to paint land, or draw round a shape to fill it; switch to Water to carve out seas, bays and lakes. The coast draws itself' },
  { id: 'line', icon: PencilLine, label: 'Line', hint: 'Drag to draw rivers, roads, trails and borders' },
  { id: 'stamp', icon: Mountains, label: 'Place', hint: 'Click to place a piece. Click and hold, then drag, to scatter lots of them' },
  { id: 'label', icon: TextT, label: 'Label', hint: 'Click to place text, or drag to write it along a curve' },
  { id: 'erase', icon: Eraser, label: 'Erase', hint: 'Click a piece, line, label or painted stroke to delete it, or drag across several' },
]

const BATTLE_TOOLS: ToolDef[] = [
  { id: 'select', icon: Cursor, label: 'Select', hint: 'Click a piece, line or label, a room’s edge or a painted stroke to edit it, drag to move it' },
  { id: 'hand', icon: Hand, label: 'Pan', hint: 'Drag to move around. Scroll, pinch or use + and − to zoom' },
  { id: 'land', icon: PaintBrush, label: 'Ground', hint: 'Drag to paint grass, dirt, sand, stone, mud, snow, floors or water. Where two kinds meet they blend softly' },
  { id: 'room', icon: Wall, label: 'Rooms', hint: 'Drag to dig out a room, passage or cave. Rooms that touch join up, and the walls draw themselves' },
  { id: 'line', icon: PencilLine, label: 'Line', hint: 'Drag to draw fences, hedges, stone walls and cliff edges' },
  { id: 'tiles', icon: CastleTurret, label: 'Wall pieces', hint: 'Drag along the squares to build a wall or fence from a map pack’s pieces. It joins up at corners and crossings by itself' },
  { id: 'stamp', icon: Tree, label: 'Place', hint: 'Click to place a piece. Click and hold, then drag, to scatter lots of them' },
  { id: 'label', icon: TextT, label: 'Label', hint: 'Click to place text, or drag to write it along a curve' },
  { id: 'erase', icon: Eraser, label: 'Erase', hint: 'Click a piece, line or label, a room’s edge or a painted stroke to delete it, or drag across several' },
]

const CITY_TOOLS: ToolDef[] = [
  { id: 'select', icon: Cursor, label: 'Select', hint: 'Click a piece, line, label or painted stroke to edit it, drag to move it' },
  { id: 'hand', icon: Hand, label: 'Pan', hint: 'Drag to move around. Scroll, pinch or use + and − to zoom' },
  { id: 'land', icon: PaintBrush, label: 'Ground', hint: 'Drag to paint grass, dirt, sand, paving stones, mud, snow or water: squares, gardens, ponds and canals' },
  { id: 'coast', icon: Waves, label: 'Coast', hint: 'Drag to paint land, or draw round a shape to fill it; switch to Sea to carve out the sea, a harbour or a lake. The coast draws itself' },
  { id: 'line', icon: PencilLine, label: 'Line', hint: 'Drag to draw streets, town walls, stone walls, fences, hedges and rivers' },
  { id: 'stamp', icon: House, label: 'Place', hint: 'Click to place a piece. Click and hold, then drag, to scatter lots of them' },
  { id: 'label', icon: TextT, label: 'Label', hint: 'Click to place text, or drag to write it along a curve' },
  { id: 'erase', icon: Eraser, label: 'Erase', hint: 'Click a piece, line, label or painted stroke to delete it, or drag across several' },
]

/** Which kinds of line each kind of map offers. */
const WORLD_LINES: LineStyle[] = ['river', 'road', 'path', 'border', 'wall', 'ink']
const CITY_LINES: LineStyle[] = ['street', 'townwall', 'wall', 'fence', 'hedge', 'river', 'path', 'ink']
const BATTLE_LINES: LineStyle[] = ['fence', 'hedge', 'wall', 'dwall', 'cliff', 'ink']
/** Lines drawn as straight runs between the points: walls have corners. */
const STRAIGHT: LineStyle[] = ['wall', 'townwall']
/** How wide streets can be, in feet. */
/** The widths town-map streets and rivers come in, in feet, and what the ends of the range are. */
const LINE_FT = { street: [10, 15, 20, 30, 40], river: [15, 30, 50, 80, 120] }
const FT_NOTE: Record<string, string> = { 'street 10': ' (a lane)', 'street 40': ' (a high street)', 'river 15': ' (a stream)', 'river 120': ' (a great river)' }
type Way = keyof typeof LINE_FT
/** Lines drawn at a width the GM picks: streets, and rivers on town maps. */
const wayOf = (style: LineStyle, d: Pick<Drawing, 'scene'>): Way | undefined => (style === 'street' ? 'street' : style === 'river' && d.scene === 'city' ? 'river' : undefined)

/** The Ground brush: what it paints, how wide, and whether it stops at the walls of rooms. */
type GroundBrush = { ground: GroundId; size: number; inside: boolean }
/** The Ground brush's sizes go up in 5 ft squares on battle maps, and in 25 ft on town maps (where a square is tiny). */
const groundStep = (d: Drawing) => (d.gridSize || 70) * (d.scene === 'city' ? 5 : 1)
/** The Land and Coast brush: land or water, painted along a stroke as wide as `size`, or (`shape`) everything inside an outline. */
type LandBrush = { mode: 'land' | 'water'; size: number; shape?: boolean }
/** New lines: how wide a street is, in feet, and which tower stands at a town wall's corners (-1 for none). */
type LineOpts = { ft: Record<Way, number>; towers: number }
/** Laid floors stop at the walls unless you say otherwise; natural ground goes everywhere. */
const FLOORS: GroundId[] = ['paving', 'floor', 'boards']
/** The grounds a map offers: town maps are outdoors, so no floors or boards. */
const groundsFor = (city: boolean) => (Object.keys(GROUNDS) as (keyof typeof GROUNDS)[]).filter((g) => !city || (g !== 'floor' && g !== 'boards'))
/** The Walls tool: the set it builds with (a pack asset name), and whether it builds, puts in doorways or broken stretches, or takes wall away. */
type TileBrush = { set?: string; mode: 'build' | TileMark | 'remove' }
/** The squares a drag from a to b passes over, in order. */
function squaresAlong(a: Point, b: Point, g: number): [number, number][] {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g / 4)))
  const out: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const c = Math.floor((a[0] + ((b[0] - a[0]) * i) / n) / g)
    const r = Math.floor((a[1] + ((b[1] - a[1]) * i) / n) / g)
    const last = out[out.length - 1]
    if (!last || last[0] !== c || last[1] !== r) out.push([c, r])
  }
  return out
}
/** How the Rooms tool digs: its shape, digging out or filling in, passage width and cave brush size (px), and grid snapping. */
type RoomBrush = { shape: RoomStroke['shape']; mode: RoomStroke['mode']; width: number; cave: number; snap: boolean; secret: boolean }
const ROOM_SHAPES: { id: RoomStroke['shape']; icon: string; label: string; hint: string }[] = [
  { id: 'rect', icon: '▭', label: 'Room', hint: 'Drag from corner to corner' },
  { id: 'round', icon: '◯', label: 'Round room', hint: 'Drag from corner to corner; the room is the oval inside' },
  { id: 'corridor', icon: '═', label: 'Passage', hint: 'Drag along the way it goes; it straightens itself out' },
  { id: 'cave', icon: '☁', label: 'Cave', hint: 'Drag freely; the walls come out rough, like rock' },
]

/** Starting sizes for battle-map pieces, at 70 px to a 5 ft square (scaled to the map's grid). */
const BATTLE_SIZE: Record<string, number> = {
  'bm-tree': 170, 'bm-pine': 130, 'bm-dead-tree': 140, 'bm-bush': 60, 'bm-grass': 34, 'bm-flowers': 44, 'bm-reeds': 50, 'bm-fern': 44, 'bm-mushrooms': 30,
  'bm-stump': 44, 'bm-log': 190, 'bm-rock': 70, 'bm-rocks': 100, 'bm-lilypads': 60,
  'bm-tent': 150, 'bm-campfire': 70, 'bm-bedroll': 80, 'bm-cart': 210, 'bm-crate': 46, 'bm-barrel': 38, 'bm-sacks': 56, 'bm-woodpile': 90, 'bm-chest': 46,
  'bm-well': 95, 'bm-haystack': 110, 'bm-stall': 170, 'bm-table': 120, 'bm-gravestone': 36, 'bm-statue': 80, 'bm-signpost': 64, 'bm-rowboat': 160,
  'bm-cottage': 320, 'bm-house': 330, 'bm-barn': 430, 'bm-tower': 230, 'bm-chapel': 400, 'bm-ruin': 380, 'bm-bridge': 300, 'bm-tent-large': 290,
  'dg-door': 70, 'dg-double-door': 140, 'dg-portcullis': 70, 'dg-arch': 70, 'dg-trapdoor': 70, 'dg-grate': 60,
  'dg-stairs': 140, 'dg-spiral': 140, 'dg-pillar': 50, 'dg-pillar-square': 50, 'dg-pit': 140, 'dg-rubble': 100, 'dg-bones': 70,
  'dg-brazier': 50, 'dg-torch': 50, 'dg-altar': 140, 'dg-sarcophagus': 140, 'dg-coffin': 120, 'dg-bookshelf': 140, 'dg-bed': 140,
  'dg-throne': 90, 'dg-cage': 120, 'dg-rug': 200, 'dg-weapon-rack': 140, 'dg-cauldron': 70, 'dg-magic-circle': 280,
  'gm-secret-door': 70, 'gm-trap': 70, 'gm-treasure': 46, 'gm-danger': 46,
}

/** Starting sizes for town pieces, at 7 px to a 5 ft square (scaled to the map's grid). */
const CITY_SIZE: Record<string, number> = {
  'ct-houses': 140, 'ct-manor': 180, 'ct-guildhall': 150, 'ct-market': 150, 'ct-keep': 350, 'ct-cathedral': 300, 'ct-gatehouse': 75, 'ct-wall-tower': 42,
  'ct-pier': 160, 'ct-ship': 110, 'ct-fields': 400, 'ct-boats': 90,
}

/** Starting sizes for library pieces, at a 1400 px map (scaled to the map's size). */
const PIECE_SIZE: Record<string, number> = {
  mountain: 36, 'mountain-soft': 30, 'mountain-small': 18, hill: 14, downs: 14, volcano: 60,
  tree: 13, pine: 15, 'tree-tiny': 9, 'forest-clump': 46, 'wood-stipple': 46, grass: 9, marsh: 16, palm: 18, scrub: 12, 'dead-tree': 15,
  bridge: 26, cave: 26, lake: 34, inn: 24, mine: 26,
  'city-dot': 9, 'compass-rose': 120, cartouche: 320, 'scale-bar': 160, ship: 50, 'sea-serpent': 56, cloud: 100, waves: 22, whirlpool: 30,
}
const pieceSize = (asset: string, W: number, H: number, gridSize = 70) => {
  // the GM's own pack pieces know their size on the grid
  if (isPackAsset(asset)) return Atlas.assets[asset]?.sizeFor?.(gridSize, W, H) ?? Math.round(gridSize || 70)
  if (asset.startsWith('ct-')) return Math.round(((CITY_SIZE[asset] ?? 120) * (gridSize || CITY_GRID)) / CITY_GRID)
  if (/^(bm|dg)-/.test(asset)) return Math.round(((BATTLE_SIZE[asset] ?? 80) * (gridSize || 70)) / 70)
  // the GM's marks are a square across on battle maps, and much the same on others (where a square is tiny or not there)
  if (asset.startsWith('gm-')) return Math.round(((BATTLE_SIZE[asset] ?? 60) * (gridSize >= 20 ? gridSize : 70)) / 70)
  const def = Atlas.assets[asset]
  const base = PIECE_SIZE[asset] ?? (def?.category === 'settlements' ? 34 : def?.category === 'landmarks' ? 30 : 30)
  return Math.round(base * Math.max(1, Math.max(W, H) / 1400))
}
/** Natural things get flipped at random, so a range of mountains doesn't all lean the same way. */
const flips = (asset: string) => ['mountains', 'hills', 'vegetation', 'bm-trees', 'bm-plants', 'bm-rocks'].includes(Atlas.assets[asset]?.category ?? '')
/** Natural pieces are drawn fresh from a seed; versions 1 to 8 are fixed seeds, so they can be previewed and picked. */
const versionSeed = (v: number) => 1000 + v * 7919
const randomSeed = () => 1 + Math.floor(Math.random() * 2 ** 30)
/**
 * What the Place tool puts down: a piece, its size and version, how it's turned, and any other
 * pieces mixed in with it (the brush then picks one of them at random each time).
 */
/** How a piece is turned: as drawn or by so many degrees, every which way, or (town maps) lined up with the nearest street. */
type Turn = number | 'random' | 'street'
type PieceChoice = { asset: string; size: number; variant: number | 'random'; turn: Turn; mix: string[]; tint?: boolean; state?: string }
/** On town maps, buildings and fields line up with the streets and keep off them. */
const LINES_UP = ['ct-houses', 'ct-castle', 'ct-fields', 'bm-buildings']
const linesUp = (asset: string) => (LINES_UP.includes(Atlas.assets[asset]?.category ?? '') || LINES_UP.includes(asset)) && !WALL_PIECES.includes(asset)
/** Camp gear and loose things look best turned every which way; town buildings face the street; everything else starts as drawn. */
const defaultTurn = (asset: string, d: Pick<Drawing, 'scene'>): Turn =>
  d.scene === 'city' && linesUp(asset)
    ? 'street'
    : ['bm-camp', 'bm-objects'].includes(Atlas.assets[asset]?.category ?? '') || ['dg-rubble', 'dg-bones'].includes(asset)
      ? 'random'
      : 0
/** Doors start as a plain closed door, and the GM's marks as the plainest one; other versions are a pick away. */
const choose = (asset: string, W: number, H: number, d: Pick<Drawing, 'scene' | 'gridSize'>): PieceChoice => ({
  asset, size: pieceSize(asset, W, H, d.gridSize), variant: isDoor(asset) || asset.startsWith('gm-') ? 0 : 'random', turn: defaultTurn(asset, d), mix: [],
})
/** Doors (and secret doors) go into walls one at a time. */
const isDoor = (asset: string) => Atlas.assets[asset]?.category === 'dg-doors' || asset === 'gm-secret-door'

/** Other words people search the piece library with. */
const KEYWORDS: Record<string, string> = {
  bridge: 'crossing river ford viaduct arch rope', cave: 'cavern grotto lair den tunnel entrance', lake: 'pond pool mere tarn water loch', inn: 'tavern pub alehouse hostelry rest', mine: 'pit quarry shaft dig ore tunnel',
  'bm-pine': 'tree conifer fir', 'bm-bush': 'shrub', 'bm-dead-tree': 'dead', 'bm-log': 'tree', 'bm-rock': 'stone', 'bm-rocks': 'stones boulders',
  'bm-lilypads': 'pond lake', 'bm-reeds': 'pond marsh swamp', 'bm-campfire': 'fire', 'bm-bedroll': 'bed sleeping', 'bm-woodpile': 'logs firewood',
  'bm-cart': 'wagon', 'bm-sacks': 'bags grain', 'bm-chest': 'treasure loot', 'bm-table': 'tavern chairs', 'bm-rowboat': 'boat ship',
  'bm-haystack': 'hay farm', 'bm-well': 'water', 'bm-stall': 'market shop', 'bm-gravestone': 'grave tomb cemetery', 'bm-statue': 'fountain monument',
  'bm-signpost': 'sign road', 'bm-cottage': 'house hut', 'bm-house': 'home building', 'bm-barn': 'farm', 'bm-tower': 'castle keep',
  'bm-chapel': 'church temple shrine', 'bm-ruin': 'ruins', 'bm-tent-large': 'tent marquee', 'bm-tent': 'camp',
  'gm-secret-door': 'hidden concealed passage wall secret', 'gm-trap': 'pit snare plate darts glyph secret', 'gm-treasure': 'loot gold hoard coins gem key secret',
  'gm-danger': 'ambush monster skull warning watcher patrol encounter secret',
  'dg-door': 'doorway plank wooden entrance', 'dg-double-door': 'doors gate grand entrance', 'dg-portcullis': 'gate bars iron grille', 'dg-arch': 'archway doorway opening curtain',
  'dg-trapdoor': 'hatch trap floor ladder', 'dg-grate': 'drain sewer grille', 'dg-stairs': 'steps staircase up down descend ladder', 'dg-spiral': 'stairs steps winding staircase tower',
  'dg-pillar': 'column post support colonnade', 'dg-pillar-square': 'column pier buttress post', 'dg-pit': 'hole trap chasm shaft well', 'dg-rubble': 'rocks stones collapse debris masonry',
  'dg-bones': 'skeleton skull remains corpse', 'dg-altar': 'shrine temple sacrifice offering', 'dg-sarcophagus': 'tomb crypt grave effigy',
  'dg-coffin': 'casket burial crypt undead', 'dg-bookshelf': 'library books scrolls study', 'dg-bed': 'cot bunk sleep barracks',
  'dg-throne': 'seat chair king dais', 'dg-cage': 'prison cell bars jail', 'dg-rug': 'carpet mat fur hide',
  'dg-weapon-rack': 'armoury armory arms swords shields', 'dg-cauldron': 'pot witch brew kitchen', 'dg-magic-circle': 'ritual summoning pentagram runes sigil', 'dg-brazier': 'fire coals firepit flame light', 'dg-torch': 'fire light sconce lantern candle flame',
  'ct-houses': 'house home row terrace street block town', 'ct-manor': 'mansion noble estate villa house', 'ct-guildhall': 'hall inn tavern town hall warehouse mill',
  'ct-market': 'square plaza fair stalls shops fountain', 'ct-keep': 'castle fort fortress citadel palace', 'ct-cathedral': 'church temple abbey monastery chapel shrine',
  'ct-gatehouse': 'gate wall entrance', 'ct-wall-tower': 'tower turret wall bastion', 'ct-pier': 'dock jetty quay wharf harbour harbor',
  'ct-ship': 'boat galleon caravel cog galley longship', 'ct-fields': 'farm farmland crops orchard vineyard', 'ct-boats': 'rowboat fishing boats',
  pine: 'tree', palm: 'tree', 'dead-tree': 'tree', 'forest-clump': 'trees woods', 'wood-stipple': 'trees woods', ship: 'boat', city: 'town',
  port: 'harbour harbor town', village: 'town', castle: 'fort keep', 'city-dot': 'town', 'compass-rose': 'north', cartouche: 'title',
}

/** How close the scatter brush packs pieces, as a share of their size. */
const THICKNESS = [
  { label: 'Sparse', gap: 1.5 },
  { label: 'Light', gap: 1.1 },
  { label: 'Medium', gap: 0.8 },
  { label: 'Thick', gap: 0.6 },
  { label: 'Packed', gap: 0.42 },
]
/** The piece the Place tool starts with on each kind of map. */
const firstPiece = (d: Drawing) => (d.scene === 'battle' ? (d.outside === 'rock' ? 'dg-pillar' : 'bm-tree') : d.scene === 'city' ? 'ct-houses' : 'mountain')
/** Town walls are the only lines gatehouses and wall towers snap to. */
const WALL_PIECES = ['ct-gatehouse', 'ct-wall-tower']

/** Scattered natural things and towns stay on land; ships, serpents and waves stay at sea. */
const ASHORE = ['mountains', 'hills', 'vegetation', 'settlements', 'landmarks', 'symbols']
/** Pieces that stand for a place on a world map: putting one down asks what the place is. */
const PLACES = ['settlements', 'landmarks', 'symbols']

/** A room, or a brush stroke of ground or land: drawn by dragging, picked by Select like a piece. */
type Stroke = RoomStroke | GroundStroke | LandStroke
/** The drawing without these pieces, lines, labels, rooms and brush strokes. */
const without = (d: Drawing, ids: Set<string>): Drawing => ({
  ...d,
  shapes: d.shapes.filter((s) => !ids.has(s.id)),
  ...(d.rooms ? { rooms: d.rooms.filter((r) => !ids.has(r.id)) } : {}),
  ...(d.ground ? { ground: d.ground.filter((g) => !ids.has(g.id)) } : {}),
  ...(d.land ? { land: d.land.filter((l) => !ids.has(l.id)) } : {}),
})
/** How many Undo (and Redo) steps are kept for a map when you leave it, in this tab only. */
const UNDO_KEPT = 15
const undoKey = (mapId: string) => `mapUndo.${mapId}`
/** A short fingerprint of a drawing, to tell whether the map is still as it was when its Undo steps were kept. */
function fingerprint(d: Drawing) {
  const t = JSON.stringify(d)
  let h = 2166136261
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  return `${t.length}:${h >>> 0}`
}
function readUndo(mapId: string, now: Drawing): { past: Drawing[]; future: Drawing[] } {
  try {
    const raw = sessionStorage.getItem(undoKey(mapId))
    if (raw) {
      const kept = JSON.parse(raw) as { at: string; past: Drawing[]; future: Drawing[] }
      if (kept.at === fingerprint(now) && Array.isArray(kept.past) && Array.isArray(kept.future)) return kept
    }
  } catch {
    /* nothing kept, or storage is off */
  }
  return { past: [], future: [] }
}
function writeUndo(mapId: string, { drawing, past, future }: { drawing: Drawing; past: Drawing[]; future: Drawing[] }) {
  try {
    if (!past.length && !future.length) return sessionStorage.removeItem(undoKey(mapId))
    const at = fingerprint(drawing)
    // a big map's steps may not all fit: keep fewer until they do
    for (let n = UNDO_KEPT; n > 0; n = Math.floor(n / 2)) {
      try {
        sessionStorage.setItem(undoKey(mapId), JSON.stringify({ at, past: past.slice(-n), future: future.slice(0, n) }))
        return
      } catch {
        /* too big: try fewer */
      }
    }
    sessionStorage.removeItem(undoKey(mapId))
  } catch {
    /* storage is off: Undo starts afresh next time */
  }
}
/** Whether a key goes to a box being typed in (which has its own Undo), rather than to the map: sliders and ticks don't count. */
const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null
  if (!el?.closest) return false
  if (el.closest('textarea, select, [contenteditable="true"]')) return true
  return el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'submit', 'color'].includes(el.type)
}
/** Whether a click target on the map is a room or a brush stroke (rather than a piece, line or label). */
const isStrokeHit = (target: EventTarget) => !!(target as Element).closest?.('[data-id]')?.hasAttribute('data-stroke')

export default function MapBuilder() {
  const { worldId } = useWorld()
  const { mapId = '' } = useParams()
  const { isGM } = useViewMode()
  const map = useLiveQuery(async () => (await db.maps.get(mapId)) ?? null, [mapId])
  if (map === undefined) return null
  if (!isGM || map === null || map.worldId !== worldId || !map.drawing) {
    const here = map && map.worldId === worldId
    return (
      <Empty>
        This map can’t be drawn on. <Link to={`${worldPath(worldId)}/maps${here ? `/${map.id}` : ''}`}>{here ? 'Back to the map' : 'See the maps'}</Link>
      </Empty>
    )
  }
  return <Builder key={map.id} map={map as WorldMap & { drawing: Drawing }} />
}

/** Maps whose picture is older than their drawing on this device (see Builder's save), by id. */
const BEHIND = 'mapBuilder.pictureBehind.'
const isBehind = (mapId: string) => {
  try {
    return localStorage.getItem(BEHIND + mapId) === '1'
  } catch {
    return false
  }
}
/** Does this with the next frame, or soon in a tab that isn't in front (which gets none). Gives back a timer for clearTimeout, which only calls off the second. */
const nextFrame = (fn: () => void) => {
  let done = false
  const go = () => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    cancelAnimationFrame(frame)
    fn()
  }
  const frame = requestAnimationFrame(go)
  const timer = window.setTimeout(go, 150)
  return timer
}
/** Whether the picture a drawing is drawn on (if it is) is loaded, so the map can be drawn whole. */
const wholeArt = (d: Drawing) => !d.underlay || !!underlayPicture(d.underlay.imageId)
function markBehind(mapId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(BEHIND + mapId, '1')
    else localStorage.removeItem(BEHIND + mapId)
  } catch {
    /* private mode: it's still redrawn while the builder stays open */
  }
}

/**
 * A finger's tap sends its click only after the finger has lifted: a question opened as it lifts takes
 * that click itself, and a page nobody chose was linked, or the box shut at once (MAPSBUILD-2, 3). So on a
 * touch screen the question waits for the tap's own click (or a moment, for a drag, which sends none).
 */
function afterTap(e: { pointerType: string }, then: () => void) {
  if (e.pointerType === 'mouse') return then()
  let timer = 0
  const go = () => {
    window.removeEventListener('click', go, true)
    window.clearTimeout(timer)
    then()
  }
  window.addEventListener('click', go, true)
  timer = window.setTimeout(go, 400)
}

function Builder({ map }: { map: WorldMap & { drawing: Drawing } }) {
  const { worldId, world } = useWorld()
  const words = useWords()
  const W = map.width
  const H = map.height
  // an old flat-colour drawing is redrawn by hand the first time it's opened (and saved that way)
  const [drawing, setDrawing] = useState<Drawing>(() => {
    const d = toClassic(map.drawing)
    // drawn on an uploaded battle map: its squares are the picture's (Map settings › Squares), which may have changed since
    const own = map.grid?.size
    return d.underlay && d.scene === 'battle' && own && own > 0 && own !== d.gridSize ? { ...d, gridSize: own } : d
  })
  const battle = drawing.scene === 'battle'
  const city = drawing.scene === 'city'
  const top = fromAbove(drawing)
  // drawn on an uploaded picture: the picture is the land and the ground, so there are no brushes for them
  const under = !!drawing.underlay
  const TOOLS = useMemo(() => (battle ? BATTLE_TOOLS : city ? CITY_TOOLS : WORLD_TOOLS).filter((t) => !under || (t.id !== 'land' && t.id !== 'coast')), [battle, city, under])
  // Undo outlasts Done: the last few steps are kept for this tab, and come back if the map is reopened unchanged.
  const [kept] = useState(() => readUndo(map.id, drawing))
  const [past, setPast] = useState<Drawing[]>(kept.past)
  const [exporting, setExporting] = useState(false)
  const [versions, setVersions] = useState(false)
  // On a phone: the tool's options sit in a sheet over the foot of the map (folded to one line until opened), and the rarer buttons in a ⋯ menu.
  const [sheet, setSheet] = useState(false)
  const sheetHandle = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState(false)
  // see the map as players get it, without the secrets
  const [seePlayers, setSeePlayers] = useState(false)
  const playersView = useRef(false)
  useEffect(() => {
    playersView.current = seePlayers
  }, [seePlayers])
  const [future, setFuture] = useState<Drawing[]>(kept.future)
  const undoNow = useRef({ drawing, past, future })
  useEffect(() => {
    undoNow.current = { drawing, past, future }
  }, [drawing, past, future])
  useEffect(() => {
    const keep = () => writeUndo(map.id, undoNow.current)
    window.addEventListener('pagehide', keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      keep()
    }
  }, [map.id])
  // A map with something on it already opens on Select, so a first drag never paints over it by mistake (on
  // a phone a drag is how a map is moved everywhere else); a brand new one opens on its first drawing tool:
  // a fresh dungeon is all rock, so it starts on Rooms; a town starts on Place (houses)
  const opened = useLocation()
  const [tool, setTool] = useState<Tool>(() => {
    // (just made: the screen that made it says so as it opens the builder, `fresh` in the address's state)
    const fresh = !!(opened.state as { fresh?: boolean } | null)?.fresh || !(drawing.shapes.length || drawing.land?.length || drawing.ground?.length || drawing.rooms?.length)
    if (!fresh) return 'select'
    return battle && drawing.outside === 'rock' ? 'room' : city || drawing.underlay ? 'stamp' : 'land'
  })
  const [lineStyle, setLineStyle] = useState<LineStyle>(battle ? 'fence' : city ? 'street' : 'river')
  const [lineOpts, setLineOpts] = useState<LineOpts>({ ft: { street: 20, river: 50 }, towers: 0 })
  const [brush, setBrush] = useState<LandBrush>(() => ({ mode: 'land', size: Math.round(Math.max(W, H) / 16) }))
  const [piece, setPieceState] = useState<PieceChoice>(() => choose(firstPiece(drawing), W, H, drawing))
  const [recent, setRecent] = useState<string[]>(() => [piece.asset])
  // the pieces picked lately, for the "Recently used" row
  const setPiece = (next: PieceChoice) => {
    setPieceState(next)
    setRecent((r) => [...new Set([next.asset, ...next.mix, ...r])].slice(0, 8))
  }
  const [groundBrush, setGroundBrush] = useState<GroundBrush>(() => ({ ground: 'dirt', size: Math.round(groundStep(drawing) * 2), inside: false }))
  const [roomBrush, setRoomBrush] = useState<RoomBrush>(() => ({ shape: 'rect', mode: 'dig', width: drawing.gridSize || 70, cave: 2 * (drawing.gridSize || 70), snap: true, secret: false }))
  const [roomDraft, setRoomDraft] = useState<RoomStroke>()
  const [tileBrush, setTileBrush] = useState<TileBrush>({ mode: 'build' })
  const groundKits = useKits('ground')
  const [spray, setSpray] = useState(() => ({ spread: Math.round(Math.max(W, H) / 18), thickness: 3 }))
  const [labelText, setLabelText] = useState('')
  const [labelSize, setLabelSize] = useState(() => Math.round(Math.max(W, H) / 40))
  const [labelFont, setLabelFont] = useState<LabelFont>(top ? 'place' : 'region')
  const [selectedId, setSelectedId] = useState<string>()
  // Several things picked at once (two or more: one alone is selectedId, with its own panel).
  const [picked, setPicked] = useState<string[]>([])
  const [several, setSeveral] = useState(false)
  const [box, setBox] = useState<{ a: Point; b: Point }>()
  /** Picks exactly these: one opens its panel, more show the panel for several. */
  const pick = useCallback((ids: string[]) => {
    setSelectedId(ids.length === 1 ? ids[0] : undefined)
    setPicked(ids.length > 1 ? ids : [])
  }, [])
  const [view, setView] = useState({ x: 0, y: 0, w: W, h: H })
  const [draft, setDraft] = useState<Point[]>([])
  // a shape of land or water being put down corner by corner
  const [corners, setCorners] = useState<Point[]>([])
  const [saved, setSaved] = useState(true)
  const [canvas, setCanvas] = useState({ w: W, h: H })
  const svgRef = useRef<SVGSVGElement>(null)
  const artRef = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<
    | { kind: 'pan'; client: Point; view: typeof view }
    | { kind: 'draw'; points: Point[] }
    | { kind: 'room'; points: Point[] }
    | { kind: 'move'; ids: string[]; start: Point; before: Drawing; moved: boolean; drop?: string; alone?: boolean }
    | { kind: 'box'; start: Point; base: string[] }
    | { kind: 'scatter'; before: Drawing; placed: Shape[]; start: Point; at: Point; t0: number; moved: boolean; fits: (asset: string, p: Point) => boolean }
    | { kind: 'erase'; before: Drawing; ids: Set<string>; strokes: boolean }
    | { kind: 'pinch'; view: typeof view; mid: Point; dist: number }
    | { kind: 'tiles'; before: Drawing; tiles: Record<string, string>; last: Point }
  >(undefined)
  // Fingers (and pens and mice) on the map, so a second finger zooms instead of breaking the stroke.
  const pointers = useRef(new Map<number, { at: Point; touch: boolean }>())
  const owner = useRef<number>(undefined)
  const scatterTimer = useRef<number>(undefined)
  const ringRef = useRef<SVGCircleElement>(null)
  const spaceDown = useRef(false)

  // The last slider or typing change, so a run of them (dragging Size, typing a label) is one Undo step.
  const lastTweak = useRef<{ key: string; t: number }>(undefined)
  const commit = useCallback(
    (next: Drawing, before: Drawing = drawing) => {
      lastTweak.current = undefined
      setPast((p) => [...p.slice(-80), before])
      setFuture([])
      setDrawing(next)
    },
    [drawing],
  )
  /** A change made by a slider or typing: changes to the same thing in quick succession merge into one step. */
  const tweak = (key: string, next: Drawing) => {
    const now = performance.now()
    const last = lastTweak.current
    if (last?.key === key && now - last.t < 600) {
      setFuture([])
      setDrawing(next)
    } else commit(next)
    lastTweak.current = { key, t: now }
  }
  const undo = useCallback(() => {
    if (!past.length) return
    lastTweak.current = undefined
    setFuture((f) => [drawing, ...f])
    setDrawing(past[past.length - 1])
    setPast((p) => p.slice(0, -1))
  }, [past, drawing])
  const redo = useCallback(() => {
    if (!future.length) return
    lastTweak.current = undefined
    setPast((p) => [...p, drawing])
    setDrawing(future[0])
    setFuture((f) => f.slice(1))
  }, [future, drawing])
  const updateShape = (id: string, patch: Partial<Shape>) =>
    tweak(`${id}:${Object.keys(patch).sort().join()}`, { ...drawing, shapes: drawing.shapes.map((s) => (s.id === id ? ({ ...s, ...patch } as Shape) : s)) })
  /**
   * The players found a secret door: it becomes a plain door, and the secret rooms and passages it
   * leads into (those touching it, and the secret ones touching those) are shown to them too.
   */
  const revealDoor = (id: string) => {
    const door = drawing.shapes.find((s): s is Extract<Shape, { kind: 'asset' }> => s.id === id && s.kind === 'asset')
    if (!door) return
    const g = drawing.gridSize || 70
    const boxOf = (r: RoomStroke): [number, number, number, number] => {
      const pad = r.shape === 'rect' || r.shape === 'round' ? 0 : (r.size ?? (r.shape === 'cave' ? 2 * g : g)) / 2
      const xs = r.points.map((q) => q[0])
      const ys = r.points.map((q) => q[1])
      return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad]
    }
    const touch = (a: number[], b: number[], m: number) => a[0] - m < b[2] && b[0] - m < a[2] && a[1] - m < b[3] && b[1] - m < a[3]
    const secret = (drawing.rooms ?? []).filter((r) => gmOnly(r))
    const h = door.size * 0.6
    let found = secret.filter((r) => touch(boxOf(r), [door.at[0] - h, door.at[1] - h, door.at[0] + h, door.at[1] + h], 0))
    for (let more = true; more; ) {
      const next = secret.filter((r) => !found.includes(r) && found.some((f) => touch(boxOf(r), boxOf(f), 0.1 * g)))
      more = next.length > 0
      found = [...found, ...next]
    }
    const ids = new Set(found.map((r) => r.id))
    commit({
      ...drawing,
      shapes: drawing.shapes.map((s) => (s.id === id && s.kind === 'asset' ? { ...s, asset: 'dg-door', variant: 0, gm: undefined } : s)),
      // (they keep their wall, with the door in it, instead of joining the room they were hidden from)
      rooms: drawing.rooms?.map((r) => (ids.has(r.id) ? { ...r, gm: undefined, found: id } : r)),
    })
  }
  const removeShape = useCallback(
    (id: string) => {
      commit(without(drawing, new Set([id])))
      setSelectedId(undefined)
    },
    [commit, drawing],
  )
  /** Several picked things: delete them all, or lay a copy of the pieces, lines and labels a little to one side (the copy is then what's picked). */
  const removePicked = useCallback(() => {
    // an Undo can have taken some of them away already
    const ids = new Set(picked.filter((id) => isOn(drawing, id)))
    pick([])
    if (ids.size) commit(without(drawing, ids))
  }, [commit, drawing, picked, pick])
  const duplicatePicked = useCallback(() => {
    const ids = new Set(picked.length ? picked : selectedId ? [selectedId] : [])
    const these = drawing.shapes.filter((s) => ids.has(s.id))
    if (!these.length) return
    const by = Math.max(drawing.gridSize || 70, Math.max(W, H) / 60)
    const copies = copiesOf(these, by, by)
    commit({ ...drawing, shapes: [...drawing.shapes, ...copies] })
    pick(copies.map((s) => s.id))
  }, [commit, drawing, picked, selectedId, pick, W, H])
  const locked = (layer: LayerId) => !!drawing.locked?.includes(layer) || !!drawing.hidden?.includes(layer)
  /** Changes a room, or a brush stroke of ground or land (Select, then its panel). */
  const updateStroke = (id: string, patch: Partial<Stroke>) =>
    commit({
      ...drawing,
      rooms: drawing.rooms?.map((r) => (r.id === id ? ({ ...r, ...patch } as RoomStroke) : r)),
      ground: drawing.ground?.map((g) => (g.id === id ? ({ ...g, ...patch } as GroundStroke) : g)),
      land: drawing.land?.map((l) => (l.id === id ? ({ ...l, ...patch } as LandStroke) : l)),
    })

  // A fogged map's players' picture is remade once you're done drawing (not on every stroke).
  useEffect(() => () => void renderPlayerFog(map.id).catch(() => {}), [map.id])
  useEffect(() => () => window.clearInterval(scatterTimer.current), [])

  // Classic maps are painted on a canvas under the editor. It's redrawn shortly after each change,
  // and at a steady pace while changes keep coming (the scatter brush), always with the latest drawing.
  // Where only pieces, labels or lines changed, only those parts of it are drawn (src/mapArt/parts.ts);
  // anything else draws the whole map, a little at a time beside the shown one, so the screen never stands still.
  /** What the shown canvas holds; `whole`: exactly this drawing, with everything it needs (the save only uses a picture that is), but for the parts in `rough`, where new pieces were only put on top (`loose`: those pieces). */
  const lastArt = useRef<{ drawing: Drawing; canvas: HTMLCanvasElement; players: boolean; whole: boolean; loose?: Set<Shape>; rough?: Part[] }>(undefined)
  /** Goes up each time anything is drawn on the shown canvas. */
  const artTurn = useRef(0)
  /** Where parts of the map are drawn before they're copied onto the shown canvas. */
  const besideRef = useRef<HTMLCanvasElement>(undefined)
  /** The whole map being drawn just now. */
  const wholeArtJob = useRef<{ drawing: Drawing; players: boolean; stop: boolean; done: Promise<void> }>(undefined)
  /** The drawing whose strokes, rooms and lines are on the canvas: newer ones are shown lightly over it. */
  const [drawnTo, setDrawnTo] = useState(drawing)
  const waiting = useMemo(() => newMarks(drawnTo, drawing), [drawnTo, drawing])
  const drawnRef = useRef(drawing)
  const isWaiting = useRef(false)
  useEffect(() => {
    isWaiting.current = !!waiting
  }, [waiting])
  // the picture under a map drawn on an upload can reach this device after the map does: drawn again once it's here
  const underId = drawing.underlay?.imageId
  const underHere = useLiveQuery(async () => (underId ? !!(await db.assets.get(underId)) : true), [underId])
  /** Puts the map's saved picture on the canvas, if it is the map's own size; false if it can't. */
  const showSaved = useCallback(
    async (el: HTMLCanvasElement, d: Drawing, still: () => boolean) => {
      const blob = (await db.assets.get(map.imageId))?.blob
      const pic = blob ? await createImageBitmap(blob).catch(() => undefined) : undefined
      if (!pic || pic.width !== W || pic.height !== H) return false
      // changed meanwhile: that change draws the map
      if (!still()) return true
      el.width = W
      el.height = H
      el.getContext('2d')!.drawImage(pic, 0, 0)
      pic.close()
      artTurn.current++
      lastArt.current = { drawing: d, canvas: el, players: false, whole: false }
      return true
    },
    [map.imageId, W, H],
  )
  const nextArt = useRef<Drawing>(undefined)
  const artTimer = useRef<number>(undefined)
  // Opening: the map's saved picture is this very drawing (unless it was left behind), so it's shown as
  // it is and the map is first drawn at the first change.
  const savedPicture = useRef<Drawing | undefined>(!isBehind(map.id) && drawing === map.drawing ? drawing : undefined)
  // Pieces being dragged are drawn alone on a small canvas over the map as they move (where they were
  // stays drawn until they're let go, when the map is drawn again once), so a drag never draws the
  // whole map, and the drawing itself only changes when they're let go.
  const dragRef = useRef<HTMLCanvasElement>(null)
  const dragNow = useRef<{ d: Drawing; ids: string[] }>(undefined)
  const dragFrame = useRef(0)
  const drawDrag = (d: Drawing, ids: string[]) => {
    dragNow.current = { d, ids }
    if (dragFrame.current) return
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = 0
      const over = dragRef.current
      const now = dragNow.current
      if (!over || !now) return
      const these = new Set(now.ids)
      const shown = (playersView.current ? playersCopy(now.d, W, H) : now.d).shapes.filter((s) => these.has(s.id))
      // only as big as the pieces, with room for shadows and a standing house's height
      const ctx = over.getContext('2d')!
      const reach = shown.flatMap((s) => {
        if (s.kind === 'asset' || s.kind === 'stamp') return [{ at: s.at, r: s.size * 1.6 }]
        if (s.kind !== 'label') return []
        // (a curved label's lettering can run on past the ends of its curve)
        const [x, y, w, h] = labelBox(ctx, s, [W, H])
        const [, , long] = labelBox(ctx, { ...s, curve: undefined })
        const r = s.size + (s.curve ? long / 2 : 0)
        return [{ at: [x, y] as Point, r }, { at: [x + w, y + h] as Point, r }]
      })
      if (!reach.length) return void (over.width = over.height = 0)
      const x0 = Math.floor(Math.min(...reach.map((p) => p.at[0] - p.r)))
      const y0 = Math.floor(Math.min(...reach.map((p) => p.at[1] - p.r)))
      const w = Math.ceil(Math.max(...reach.map((p) => p.at[0] + p.r))) - x0
      const h = Math.ceil(Math.max(...reach.map((p) => p.at[1] + p.r))) - y0
      over.width = w
      over.height = h
      Object.assign(over.style, { left: `${(x0 / W) * 100}%`, top: `${(y0 / H) * 100}%`, width: `${(w / W) * 100}%`, height: `${(h / H) * 100}%` })
      ctx.translate(-x0, -y0)
      drawPiecesAlone(ctx, now.d, shown, W, H)
    })
  }
  /** A drag of pieces let go of half way: nothing of it stays drawn. */
  const dropDrag = () => {
    cancelAnimationFrame(dragFrame.current)
    dragFrame.current = 0
    dragNow.current = undefined
    if (dragRef.current) dragRef.current.width = dragRef.current.height = 0
  }
  /** The canvas holds this drawing now. */
  const artShown = useCallback((art: NonNullable<typeof lastArt.current>) => {
    lastArt.current = art
    // the pieces dragged alone are drawn in the map now (unless they are in hand again)
    const over = dragRef.current
    if (over && gesture.current?.kind !== 'move') over.width = over.height = 0
    const was = drawnRef.current
    if (isWaiting.current || was.land !== art.drawing.land || was.ground !== art.drawing.ground || was.rooms !== art.drawing.rooms) setDrawnTo((drawnRef.current = art.drawing))
  }, [])
  /** The whole map, drawn beside the shown one a little at a time and put in its place when it's done. */
  const drawWhole = useCallback(
    (d: Drawing, players: boolean, ready: boolean) => {
      const job = { drawing: d, players, stop: false, done: Promise.resolve() }
      job.done = (async () => {
        const t0 = performance.now()
        const art = await renderClassicSoon(players ? playersCopy(d, W, H) : d, W, H, () => job.stop, () => !!gesture.current).finally(() => {
          if (wholeArtJob.current === job) wholeArtJob.current = undefined
        })
        if (!art || job.stop) return
        if (import.meta.env.DEV) console.debug(`map drawn in ${Math.round(performance.now() - t0)} ms`)
        const el = artRef.current ?? lastArt.current?.canvas ?? art
        if (el !== art) {
          if (el.width !== W || el.height !== H) {
            el.width = W
            el.height = H
          }
          const ctx = el.getContext('2d')!
          artTurn.current++
          ctx.clearRect(0, 0, W, H)
          ctx.drawImage(art, 0, 0)
          // (let go of at once: a phone holds only so much canvas)
          art.width = art.height = 0
        }
        artShown({ drawing: d, canvas: el, players, whole: ready && wholeArt(d) })
      })()
      wholeArtJob.current = job
      return job
    },
    [W, H, artShown],
  )
  /** New and moved pieces are drawn on top of the map as it is, until it has been drawn with them. */
  const drawLoose = useCallback(
    (d: Drawing, el: HTMLCanvasElement, rough?: Part[]) => {
      const at = lastArt.current
      if (!at || at.players || at.canvas !== el || el.width !== W || el.height !== H) return
      const had = new Set(at.drawing.shapes)
      const fresh = d.shapes.filter((s) => s.kind !== 'line' && s.kind !== 'area' && !had.has(s) && !at.loose?.has(s))
      if (!fresh.length || fresh.length > 200) return
      at.loose = new Set([...(at.loose ?? []), ...fresh])
      if (rough) at.rough = eachOnce([...(at.rough ?? []), ...rough])
      else at.whole = false
      artTurn.current++
      drawPiecesAlone(el.getContext('2d')!, d, fresh, W, H)
      const over = dragRef.current
      if (over && gesture.current?.kind !== 'move') over.width = over.height = 0
    },
    [W, H],
  )
  const drawNext = useCallback(async () => {
    await loadMapFonts()
    // the GM's own pack pieces need their pictures before they can be drawn
    const missing = await ensurePackArt(nextArt.current)
    artTimer.current = undefined
    const d = nextArt.current
    const el = artRef.current
    if (!d || !el) return
    const players = playersView.current
    if (d === savedPicture.current && !players && (await showSaved(el, d, () => nextArt.current === d && artTimer.current === undefined))) return
    savedPicture.current = undefined
    const at = lastArt.current
    const ready = !missing.length && wholeArt(d)
    // pieces, labels or lines alone: drawn where they are, on the map as it is
    const changed = ready && !players && at?.whole && !at.players && at.canvas === el ? changedParts(at.drawing, d, W, H) : undefined
    const parts = changed && at?.rough ? eachOnce([...changed, ...at.rough]) : changed
    if (parts && shareOf(parts, W, H) < 0.4) {
      if (wholeArtJob.current) wholeArtJob.current.stop = true
      // Pieces put down one after another: each only goes on top, which is quick even on a phone, and what
      // stands round them is drawn properly once there is a moment's pause.
      const [last, before] = changes.current
      if (last - before < 400 && performance.now() - last < 200 && onlyNewer(at!.drawing, d)) {
        drawLoose(d, el, changed)
        artTimer.current = window.setTimeout(() => void drawNext(), 250)
        return
      }
      artTurn.current++
      renderParts(d, W, H, el, parts, (besideRef.current ??= document.createElement('canvas')))
      artShown({ drawing: d, canvas: el, players, whole: true })
      return
    }
    const now = wholeArtJob.current
    // (one that only draws what the canvas shows already, begun as a tool was picked up, makes way)
    if (now && now.players === players && ready && now.drawing !== lastArt.current?.drawing) {
      // one is on its way: what is new in this one is put on top meanwhile, and its turn comes after
      if (!players) drawLoose(d, el)
      await now.done
      if (nextArt.current && !wholeArtJob.current && artTimer.current === undefined && lastArt.current?.drawing !== nextArt.current) artTimer.current = window.setTimeout(() => void drawNext(), 0)
      return
    }
    if (now) now.stop = true
    if (!players) drawLoose(d, el)
    const job = drawWhole(d, players, ready)
    await job.done
    if (!job.stop && nextArt.current !== d && artTimer.current === undefined) artTimer.current = window.setTimeout(() => void drawNext(), 0)
  }, [W, H, showSaved, artShown, drawWhole, drawLoose])
  /** When the drawing last changed, and the time before that. */
  const changes = useRef<[number, number]>([0, -1000])
  useEffect(() => {
    if (nextArt.current !== drawing) changes.current = [performance.now(), changes.current[0]]
    nextArt.current = drawing
    // (waiting for a pause in the presses: this one goes on top first)
    if (artTimer.current !== undefined && lastArt.current?.rough) {
      window.clearTimeout(artTimer.current)
      artTimer.current = undefined
    }
    if (artTimer.current !== undefined) return
    // (with the next frame when only a part of it may need drawing, so presses that come faster than that are drawn together)
    artTimer.current = lastArt.current?.whole ? nextFrame(() => void drawNext()) : window.setTimeout(() => void drawNext(), 40)
  }, [drawing, W, H, seePlayers, underHere, drawNext])
  useEffect(
    () => () => {
      window.clearTimeout(artTimer.current)
      artTimer.current = undefined
      // (one a save is waiting for is drawn to its end)
      if (wholeArtJob.current && !unsaved.current && !inFlight.current) wholeArtJob.current.stop = true
    },
    [],
  )
  /** The picture of this drawing for saving: the shown one if it is this drawing exactly, else drawn now, a little at a time. */
  const savedArt = useCallback(
    async (d: Drawing) => {
      const job = wholeArtJob.current
      if (job?.drawing === d && !job.players) await job.done
      const shown = lastArt.current
      if (shown?.drawing === d && !shown.players && shown.whole && !shown.rough) {
        // The canvas is copied as this is asked, so what is drawn on it from now on isn't in it. Only a browser
        // that can't make WebP asks twice: if anything was drawn in between (something GM only, perhaps, on a
        // map whose picture players get), it is drawn again from this drawing instead.
        const turn = artTurn.current
        const blob = await classicBlob(shown.canvas)
        if (blob.type === 'image/webp' || turn === artTurn.current) return blob
      }
      return classicBlob((await renderClassicSoon(d, W, H))!)
    },
    [W, H],
  )
  // Picking up a tool, or a piece: the map is drawn from its drawing once, behind the saved picture that is
  // shown, so the first mark can be drawn on it at once.
  const toolAtFirst = useRef(tool)
  useEffect(() => {
    if (tool === toolAtFirst.current && !selectedId) return
    toolAtFirst.current = 'hand'
    if ((tool === 'select' || tool === 'hand') && !selectedId) return
    const t = window.setTimeout(() => {
      if (lastArt.current?.whole || wholeArtJob.current || artTimer.current !== undefined || playersView.current) return
      savedPicture.current = undefined
      void drawNext()
    }, 250)
    return () => window.clearTimeout(t)
  }, [tool, selectedId, drawNext])

  // Pieces linked to a page are pins on the map (so players see them by the usual rules). Their
  // outlines follow the pieces; a removed piece takes its pin with it, and Undo brings both back.
  const piecePins = useLiveQuery(() => db.pins.where({ mapId: map.id }).filter((p) => !!p.pieceId).toArray(), [map.id]) ?? []
  const removedPins = useRef(new Map<string, Pin>())
  // "What is here?": asked when one town or landmark is put on a world map, or from a piece's own panel.
  const navigate = useNavigate()
  const [askingPiece, setAskingPiece] = useState<string>()
  const allEntities = useVisibleEntities(worldId)
  const allMaps = useLiveQuery(() => db.maps.where({ worldId }).toArray(), [worldId]) ?? []
  const stored = useLiveQuery(() => db.pins.where({ mapId: map.id }).toArray(), [map.id]) ?? []
  const outlineOf = useCallback(
    (s: Extract<Shape, { kind: 'asset' }>): [number, number][] =>
      pieceOutline({ id: s.id, asset: s.asset, at: s.at, size: s.size, seed: s.seed, variant: s.variant, flip: !!s.flip, turn: s.turn }).map(([x, y]) => [
        Math.round((H - y) * 10) / 10,
        Math.round(x * 10) / 10,
      ]),
    [H],
  )
  const syncPiecePins = useCallback(
    async (d: Drawing) => {
      const pieces = new Map(d.shapes.filter((s): s is Extract<Shape, { kind: 'asset' }> => s.kind === 'asset').map((s) => [s.id, s]))
      const pins = await db.pins.where({ mapId: map.id }).filter((p) => !!p.pieceId).toArray()
      const live = new Set<string>()
      const secret = secretFloorTest(d, W, H)
      for (const pin of pins) {
        const s = pieces.get(pin.pieceId!)
        if (!s) {
          removedPins.current.set(pin.pieceId!, pin)
          await db.pins.delete(pin.id)
          continue
        }
        live.add(pin.pieceId!)
        const points = outlineOf(s)
        if (JSON.stringify(points) !== JSON.stringify(pin.points)) await db.pins.update(pin.id, { points })
        // a piece only the GM sees (or one standing in a secret room) can't be clicked by players either
        if ((gmOnly(s) || secret?.(s.at[0], s.at[1])) && pin.visibility !== 'gm') await db.pins.update(pin.id, { visibility: 'gm' })
      }
      for (const [id, pin] of removedPins.current) {
        const s = pieces.get(id)
        if (!s || live.has(id)) continue
        await db.pins.put({ ...pin, points: outlineOf(s) })
        removedPins.current.delete(id)
      }
    },
    [map.id, outlineOf, W, H],
  )
  /** A piece becomes something to click: a pin in its outline, linked to the page (and the map) chosen. */
  const linkPiece = async (piece: Extract<Shape, { kind: 'asset' }>, choice: PlaceChoice) => {
    const id = newId()
    await db.pins.add({
      id,
      worldId,
      mapId: map.id,
      label: '',
      kind: 'region',
      points: outlineOf(piece),
      color: '#e0b354',
      visibility: 'gm',
      note: '',
      pieceId: piece.id,
      ...pinLink(choice),
    })
    return id
  }
  const askedPiece = askingPiece ? drawing.shapes.find((x): x is Extract<Shape, { kind: 'asset' }> => x.id === askingPiece && x.kind === 'asset') : undefined

  // Autosave: the drawing is kept on the map, and the rendered picture replaces the map image.
  // A change still waiting to be saved is saved on the way out too (pressing Done straight away).
  const lastSaved = useRef(map.drawing)
  const unsaved = useRef<Drawing>(undefined)
  /** Drawings this tab saved, so their echo from the database isn't taken for a change made elsewhere. */
  const ours = useRef<string[]>([])
  /** The map's picture is older than its drawing: a pack piece couldn't be had when it was saved (offline). */
  const [behind, setBehind] = useState(() => isBehind(map.id))
  const save = useCallback(
    async (d: Drawing) => {
      await loadMapFonts()
      // A pack piece whose picture can't be had (offline) would be a dashed box on the map's picture:
      // the drawing is saved, and the picture waits until it can be drawn properly.
      // never draw over the upload itself (a drawing from an odd backup, or one taken off elsewhere meanwhile)
      if (drawsOverItself((await db.maps.get(map.id)) ?? map, d)) {
        setSaveError('This drawing points at the map’s own picture, so it can’t be saved. Close the builder and open the map again.')
        return
      }
      if ((await ensurePackArt(d)).length) {
        ours.current = [...ours.current.slice(-30), fingerprint(d)]
        await db.maps.update(map.id, { drawing: d })
        lastSaved.current = d
        await syncPiecePins(d)
        markBehind(map.id, true)
        setBehind(true)
        return
      }
      const blob = await savedArt(d)
      const whole = wholeArt(d)
      // with secrets on it, the players get a picture of their own without them
      const forThem = hasSecrets(d) ? await classicBlob((await renderClassicSoon(playersCopy(d, W, H), W, H))!) : undefined
      // the picture under the drawing was let go of meanwhile: drawn without it, so not saved (it waits, as for a missing pack piece)
      if (!whole || !wholeArt(d)) {
        ours.current = [...ours.current.slice(-30), fingerprint(d)]
        await db.maps.update(map.id, { drawing: d })
        lastSaved.current = d
        await syncPiecePins(d)
        markBehind(map.id, true)
        setBehind(true)
        return
      }
      // The pictures the GM lays over this map and shows are on the players' copy too (src/pictureLayers.ts).
      const over = await withShownPictures({ id: map.id, worldId, imageId: map.imageId }, blob, forThem)
      const now = Date.now()
      // The drawing as it was before this spell of drawing is kept as a version (Versions › Restore).
      await keepBeforeChange({ id: map.id, worldId }, lastSaved.current)
      await db.transaction('rw', [db.maps, db.assets], async () => {
        let playerImageId = (await db.maps.get(map.id))?.playerImageId
        const forThem = over.blob
        const paintedFrom = over.mark(now, blob.size)
        const had = playerImageId ? await db.assets.get(playerImageId) : undefined
        if (over.leave && had) {
          // (a shown layer's picture isn't on this device: the copy players have stays, never one with that layer missing)
        } else if (forThem && had) {
          await db.assets.update(had.id, { blob: forThem, size: forThem.size, mime: forThem.type, updatedAt: now, paintedFrom })
        } else if (forThem) {
          playerImageId = newId()
          await db.assets.add({
            id: playerImageId,
            worldId,
            name: `${map.name} (players’ copy).${forThem.type === 'image/webp' ? 'webp' : 'jpg'}`,
            mime: forThem.type,
            size: forThem.size,
            blob: forThem,
            tags: ['map', 'drawn', 'players'],
            // Only reaches players through the map; never listed for them on its own.
            visibility: 'gm',
            createdAt: now,
            updatedAt: now,
            ...(paintedFrom ? { paintedFrom } : {}),
          })
        } else if (playerImageId) {
          await db.assets.delete(playerImageId)
          playerImageId = undefined
        }
        ours.current = [...ours.current.slice(-30), fingerprint(d)]
        await db.maps.update(map.id, { drawing: d, playerImageId })
        await db.assets.update(map.imageId, { blob, size: blob.size, mime: blob.type, updatedAt: now })
      })
      await over.after().catch(() => {})
      lastSaved.current = d
      await syncPiecePins(d)
      markBehind(map.id, false)
      setBehind(false)
    },
    [map.id, map.imageId, map.name, worldId, W, H, syncPiecePins, savedArt],
  )
  // Saves run one after another, so an older one finishing late can't say "Saved" over newer strokes.
  const latest = useRef(drawing)
  const saving = useRef<Promise<void>>(Promise.resolve())
  const inFlight = useRef(0)
  const [saveError, setSaveError] = useState('')
  const queueSave = useCallback(
    (d: Drawing, force = false) => {
      inFlight.current++
      const run = saving.current.then(async () => {
        try {
          if (d !== lastSaved.current || force) await save(d)
          setSaveError('')
        } catch (e) {
          console.warn('Map save failed', e)
          // still waiting to be saved: leaving the page, the next stroke or Try again saves it
          unsaved.current ??= latest.current
          setSaveError(e instanceof Error && /quota/i.test(e.name + e.message) ? 'this device has run out of room.' : 'try again in a moment, and keep this page open until it says Saved.')
        }
        inFlight.current--
        if (latest.current === lastSaved.current) setSaved(true)
      })
      saving.current = run
      return run
    },
    [save],
  )
  useEffect(() => {
    latest.current = drawing
    if (drawing === lastSaved.current && !inFlight.current) {
      // back to what's saved (an Undo straight away, say)
      unsaved.current = undefined
      setSaved(true)
      return
    }
    setSaved(false)
    unsaved.current = drawing
    const t = setTimeout(() => {
      unsaved.current = undefined
      void queueSave(drawing)
    }, 800)
    return () => clearTimeout(t)
  }, [drawing, queueSave])
  // The picture was left behind (a pack piece couldn't be had): it's drawn again when the builder
  // opens and when the device comes back online, once the pieces can be fetched.
  useEffect(() => {
    if (!behind) return
    const redraw = () => {
      if (navigator.onLine) void queueSave(latest.current, true)
    }
    redraw()
    window.addEventListener('online', redraw)
    return () => window.removeEventListener('online', redraw)
  }, [behind, queueSave])

  // The map changed elsewhere while it was open here (another device's sync, a co-GM, another tab).
  // With nothing of this tab's waiting to be saved, the builder takes the new drawing in; otherwise
  // this tab's drawing is saved as usual and the other one is kept as a named version first.
  const seen = useRef(map.drawing)
  useEffect(() => {
    const incoming = map.drawing
    if (incoming === seen.current) return
    seen.current = incoming
    const print = fingerprint(incoming)
    if (ours.current.includes(print) || print === fingerprint(lastSaved.current)) return
    if (!unsaved.current && !inFlight.current && latest.current === lastSaved.current) {
      const next = toClassic(incoming)
      lastSaved.current = next
      setPast((p) => [...p.slice(-80), latest.current])
      setFuture([])
      setDrawing(next)
      toast('This map was changed on another device. The builder now shows that version (Undo goes back).')
    } else {
      void keepMapVersion(map, incoming, 'Changed on another device').then(() =>
        toast('This map was changed on another device while you drew here. Your drawing is kept; the other one is under Versions as “Changed on another device”.'),
      )
    }
  }, [map, map.drawing])

  const retrySave = () => {
    unsaved.current = undefined
    void queueSave(latest.current)
  }
  useEffect(
    () => () => {
      const d = unsaved.current
      unsaved.current = undefined
      if (d) void queueSave(d).then(() => renderPlayerFog(map.id).catch(() => {}))
    },
    [queueSave, map.id],
  )

  useEffect(() => {
    if (saved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saved])

  const toMap = (e: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current!
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse())
    return [p.x, p.y]
  }
  // The view always matches the canvas's shape, so one screen pixel is the same distance both ways.
  const upp = view.w / canvas.w
  const unitsPerPixel = () => upp
  // The line picked with Select, whose bends get dots (not while its layer is locked or hidden).
  const bendable = tool === 'select' ? drawing.shapes.find((s): s is Extract<Shape, { kind: 'line' }> => s.id === selectedId && s.kind === 'line' && !locked(layerOf(s))) : undefined
  const bending = useBending({
    line: bendable,
    upp,
    toMap,
    change: (id, points, key) => {
      const next = { ...drawing, shapes: drawing.shapes.map((s) => (s.id === id && s.kind === 'line' ? { ...s, points } : s)) }
      if (key) tweak(key, next)
      else commit(next)
    },
  })
  const firstDot = useFirstDot(bending)

  /** Land and Coast with Shape picked: an outline is drawn and everything inside it is land (or water). */
  const outlining = brush.shape && (tool === 'coast' || (tool === 'land' && !fromAbove(drawing)))
  useEffect(() => {
    if (!outlining) setCorners([])
  }, [outlining])
  const fillShape = (outline: Point[]) => {
    setCorners([])
    const [xs, ys] = [outline.map((q) => q[0]), outline.map((q) => q[1])]
    const small = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 3 * upp
    if (outline.length < 3 || small) return
    // (the brush's size is kept with it: an older copy of the app, which knows no shapes, draws the outline)
    commit({ ...drawing, land: [...(drawing.land ?? []), { id: newId(), mode: brush.mode, size: brush.size, points: outline, fill: true }] })
  }
  const cornerReach = (onTouch() ? 24 : 12) * upp

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const typing = isTyping(e.target)
      if (e.code === 'Space' && !typing) spaceDown.current = true
      if (typing) return
      if (outlining && corners.length && !e.altKey) {
        // a shape under way: Enter fills it, Backspace or Ctrl+Z takes back its last corner, Esc drops it
        const back = e.key === 'Backspace' || e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z')
        const enter = e.key === 'Enter' && !(e.target as HTMLElement | null)?.closest?.('button, a, summary, [role="button"]')
        if (back || enter || e.key === 'Escape') {
          e.preventDefault()
          if (enter) fillShape(corners)
          else setCorners(back ? corners.slice(0, -1) : [])
          return
        }
      }
      if (bending.i !== undefined && (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Escape')) {
        // a bend in hand goes before the line it is on
        e.preventDefault()
        if (e.key === 'Escape') bending.hold(undefined)
        else bending.drop(bending.i)
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && (selectedId || picked.length)) {
        e.preventDefault()
        duplicatePicked()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && picked.length) {
        removePicked()
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && picked.length) {
        // R turns everything picked together, about its middle
        const next = turnThings(drawing, new Set(picked), e.shiftKey ? -15 : 15, canTurn)
        if (next !== drawing) tweak('turn-picked', next)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        removeShape(selectedId)
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && selectedId) {
        // R turns the selected piece a little clockwise, Shift+R the other way
        const s = drawing.shapes.find((x) => x.id === selectedId)
        if (s?.kind === 'asset' && canTurn(s.asset)) {
          const turn = ((((s.turn ?? 0) + (e.shiftKey ? -15 : 15)) % 360) + 360) % 360
          commit({ ...drawing, shapes: drawing.shapes.map((x) => (x.id === s.id ? { ...s, turn } : x)) })
        }
      } else if (e.key === 'Escape') {
        // Esc lets go of what's selected or under way first, then goes back to Select
        if (!selectedId && !picked.length && !gesture.current) setTool('select')
        pick([])
        setBox(undefined)
        setDraft([])
        setRoomDraft(undefined)
        // a move let go of half way goes back where it was
        if (gesture.current?.kind === 'move') setDrawing(gesture.current.before)
        gesture.current = undefined
        dropDrag()
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !gesture.current) {
        const next = TOOLS.find((t) => TOOL_KEYS[t.id] === e.key.toUpperCase())
        if (next) setTool(next.id)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [undo, redo, removeShape, removePicked, duplicatePicked, pick, picked, selectedId, drawing, commit, TOOLS, corners, outlining, bending]) // eslint-disable-line react-hooks/exhaustive-deps

  const fitView = useCallback(
    (cw: number, ch: number) => {
      const k = Math.max(W / cw, H / ch)
      setView({ x: (W - cw * k) / 2, y: (H - ch * k) / 2, w: cw * k, h: ch * k })
    },
    [W, H],
  )
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    let first = true
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      setCanvas({ w: width, h: height })
      if (first) fitView(width, height)
      else setView((v) => ({ ...v, h: v.w * (height / width) }))
      first = false
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [fitView])
  const shapeAt = (target: EventTarget) => (target as Element).closest?.('[data-id]')?.getAttribute('data-id') ?? undefined
  /** Whether nothing new can go on a layer. Said when someone draws there, with a button that opens it (MAPSBUILD-19): the tool looked broken. */
  const shut = (layer: LayerId) => {
    const hid = !!drawing.hidden?.includes(layer)
    const lock = !!drawing.locked?.includes(layer)
    if (!hid && !lock) return false
    const name = layersFor(drawing.scene).find((l) => l.id === layer)?.label ?? 'That'
    const open = () => {
      const now = latest.current
      commit({ ...now, hidden: now.hidden?.filter((l) => l !== layer), locked: now.locked?.filter((l) => l !== layer) }, now)
    }
    toast(`The layer “${name}” is ${hid && lock ? 'hidden and locked' : hid ? 'hidden' : 'locked'}, so nothing new goes on it.`, open, hid && lock ? 'Show and unlock it' : hid ? 'Show it' : 'Unlock it')
    return true
  }

  /** The streets, rivers and town walls, as straight runs: what town buildings line up with and keep clear of. */
  const ways = useMemo(
    () =>
      city
        ? drawing.shapes.flatMap((s) =>
            s.kind === 'line' && (s.style === 'street' || s.style === 'townwall' || s.style === 'river')
              ? s.points.slice(1).map((b, i) => ({
                  a: s.points[i],
                  b,
                  half: s.style === 'street' ? streetWidth(s, drawing) / 2 : s.style === 'river' ? riverWidth(s, drawing) / 2 : townWallHalf(drawing),
                }))
              : [],
          )
        : [],
    [city, drawing],
  )
  /** The nearest point on any street or wall, how far off it is, and how wide that way is. */
  const nearestWay = (p: Point) => {
    let best: { at: Point; dist: number; half: number } | undefined
    for (const { a, b, half } of ways) {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
      const at: Point = [a[0] + dx * t, a[1] + dy * t]
      const dist = Math.hypot(p[0] - at[0], p[1] - at[1]) - half
      if (!best || dist < best.dist) best = { at, dist, half }
    }
    return best
  }
  /** The turn that sets a building square to the nearest street, its front (the bottom as drawn) towards it, if one is near. */
  const facingStreet = (at: Point, size: number) => {
    const w = nearestWay(at)
    if (!w || w.dist > size * 1.5) return undefined
    const [vx, vy] = [w.at[0] - at[0], w.at[1] - at[1]]
    if (!vx && !vy) return undefined
    return Math.round(((((Math.atan2(-vx, vy) * 180) / Math.PI) % 360) + 360) % 360)
  }

  /** One of the pieces in the current choice, at its own starting size scaled like the chosen one. */
  const pickPiece = () => {
    const pool = [piece.asset, ...piece.mix]
    const asset = pool[Math.floor(Math.random() * pool.length)]
    const size = asset === piece.asset ? piece.size : Math.round((pieceSize(asset, W, H, drawing.gridSize) * piece.size) / pieceSize(piece.asset, W, H, drawing.gridSize))
    return { asset, size }
  }
  const makePiece = (at: Point, { asset, size } = pickPiece()): Shape => {
    // a version picked in the panel belongs to the chosen piece; mixed-in pieces are always a surprise
    const pinned = piece.variant !== 'random' && asset === piece.asset
    const variant = pinned ? (piece.variant as number) : Math.floor(Math.random() * (Atlas.assets[asset]?.versions ?? 8))
    const turn = !canTurn(asset)
      ? 0
      : piece.turn === 'random'
        ? Math.floor(Math.random() * 360)
        : piece.turn === 'street'
          ? (facingStreet(at, size) ?? 90 * Math.floor(Math.random() * 4))
          : piece.turn
    return {
      id: newId(),
      kind: 'asset',
      asset,
      at,
      size,
      seed: pinned && Atlas.assets[asset]?.kind === 'recipe' ? versionSeed(variant) : randomSeed(),
      variant,
      ...(flips(asset) && Math.random() < 0.5 ? { flip: true } : {}),
      ...(turn ? { turn } : {}),
      ...(piece.tint && isPackAsset(asset) ? { tint: true } : {}),
      ...(piece.state && Atlas.assets[asset]?.states?.includes(piece.state) ? { state: piece.state } : {}),
    }
  }

  /** Where the scatter brush may put each piece: trees ashore, boats on the water, and so on. */
  const scatterFits = (): ((asset: string, p: Point) => boolean) => {
    const isLand = landTest(drawing, W, H)
    const indoors = floorTest(drawing, W, H)
    const rule = (asset: string): ((p: Point) => boolean) => {
      const cat = Atlas.assets[asset]?.category ?? ''
      if (top) {
        if (asset === 'bm-bridge' || asset === 'ct-pier') return () => true
        const onWater = cat === 'bm-water' || ['bm-rowboat', 'ct-ship', 'ct-boats'].includes(asset)
        // town buildings keep off the streets and walls; underground, scattered things stay on the floor
        const clear = city && linesUp(asset) ? (p: Point) => (nearestWay(p)?.dist ?? Infinity) > pieceSize(asset, W, H, drawing.gridSize) * 0.4 : () => true
        return ([x, y]) => isLand(x, y) !== onWater && indoors(x, y) && clear([x, y])
      }
      const sea = cat === 'sea' && asset !== 'cloud'
      if (!sea && !ASHORE.includes(cat)) return () => true
      return ([x, y]) => isLand(x, y) !== sea
    }
    const rules = new Map<string, (p: Point) => boolean>()
    return (asset, p) => {
      let f = rules.get(asset)
      if (!f) rules.set(asset, (f = rule(asset)))
      return f(p)
    }
  }
  // Click and hold with Place: pieces keep landing under the brush, spaced so they don't pile up.
  const scatterTick = () => {
    const g = gesture.current
    if (g?.kind !== 'scatter' || (!g.moved && performance.now() - g.t0 < 300)) return
    const gap = THICKNESS[spray.thickness].gap
    const others = [...g.before.shapes, ...g.placed].filter((s): s is Extract<Shape, { kind: 'asset' }> => s.kind === 'asset')
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * Math.PI * 2
      const d = spray.spread * Math.sqrt(Math.random())
      const at: Point = [g.at[0] + Math.cos(a) * d, g.at[1] + Math.sin(a) * d]
      const pick = pickPiece()
      if (at[0] < 0 || at[1] < 0 || at[0] > W || at[1] > H || !g.fits(pick.asset, at)) continue
      const size = Math.round(pick.size * (0.82 + Math.random() * 0.36))
      // side-on pieces may sit closer one behind another than side by side
      const side = Atlas.assets[pick.asset]?.view === 'side'
      // town buildings may touch but not stand on one another
      const g2 = city && linesUp(pick.asset) ? Math.max(gap, 0.92) : gap
      const clear = others.every((o) => Math.hypot(o.at[0] - at[0], (o.at[1] - at[1]) * (side ? 1.8 : 1)) >= ((o.size + size) / 2) * g2)
      if (!clear) continue
      g.placed.push(makePiece(at, { asset: pick.asset, size }))
      setDrawing({ ...g.before, shapes: [...g.before.shapes, ...g.placed] })
      return
    }
  }
  const showRing = (p?: Point) => {
    const ring = ringRef.current
    if (!ring) return
    ring.style.display = p ? 'inline' : 'none'
    if (p) {
      ring.setAttribute('cx', String(p[0]))
      ring.setAttribute('cy', String(p[1]))
    }
  }
  // A drag that starts on a piece, line or label erases only those; one that starts on a room or a
  // brush stroke erases only rooms and strokes (so sweeping over pieces doesn't take the floor with them).
  const eraseAt = (g: { before: Drawing; ids: Set<string>; strokes: boolean }, target: EventTarget | null) => {
    const id = target ? shapeAt(target) : undefined
    if (!id || g.ids.has(id) || isStrokeHit(target!) !== g.strokes) return
    g.ids.add(id)
    setDrawing(without(g.before, g.ids))
  }

  /** Whether a point is on the map (not in the dark margin round it). */
  const onMap = ([x, y]: Point) => x >= 0 && y >= 0 && x <= W && y <= H
  const addLabel = async (at: Point, curve?: Point[]) => {
    // a label off the edge of the map would never be seen
    if (!onMap(at)) return
    const text = labelText.trim() || (await askFirst({ title: 'Add a label', input: { label: 'Label text' }, confirm: 'Add label' }))?.trim()
    if (!text) return
    const id = newId()
    commit({
      ...drawing,
      shapes: [
        ...drawing.shapes,
        {
          id,
          kind: 'label',
          text,
          at,
          size: labelSize,
          color: '#3a2e1c',
          italic: labelFont === 'place',
          font: labelFont,
          ...(curve ? { curve } : {}),
        },
      ],
    })
    setLabelText('')
  }

  // Rooms snap to the squares: corners to where grid lines cross, passages along the middle of their squares.
  const gs = drawing.gridSize || 70
  const snapping = roomBrush.snap && drawing.grid === 'square'
  const corner = (p: Point): Point => (snapping ? [Math.round(p[0] / gs) * gs, Math.round(p[1] / gs) * gs] : p)
  const along = (p: Point, w: number): Point => {
    if (!snapping) return p
    const off = Math.round(w / gs) % 2 ? gs / 2 : 0
    return [Math.round((p[0] - off) / gs) * gs + off, Math.round((p[1] - off) / gs) * gs + off]
  }
  /** The room a drag makes, or nothing if it's too small to be one. */
  const roomOf = (pts: Point[]): RoomStroke | undefined => {
    const base = { id: newId(), mode: roomBrush.mode, ...(roomBrush.secret && roomBrush.mode === 'dig' ? { gm: true } : {}) }
    const { shape } = roomBrush
    if (shape === 'rect' || shape === 'round') {
      const a = corner(pts[0])
      const b = corner(pts[pts.length - 1])
      if (Math.abs(b[0] - a[0]) < gs / 4 || Math.abs(b[1] - a[1]) < gs / 4) return undefined
      return { ...base, shape, points: [a, b] }
    }
    if (shape === 'cave') return { ...base, shape, points: simplify(pts, 0.12 * gs), size: roomBrush.cave }
    // passages: straightened, then snapped; repeated and in-line points dropped
    const w = roomBrush.width
    const snapped = simplify(pts, snapping ? 0.6 * gs : 0.15 * gs).map((p) => along(p, w))
    const path: Point[] = []
    for (const p of snapped) if (!path.length || Math.hypot(p[0] - path[path.length - 1][0], p[1] - path[path.length - 1][1]) > 1) path.push(p)
    for (let i = path.length - 2; i > 0; i--) {
      const [a, b, c] = [path[i - 1], path[i], path[i + 1]]
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])
      if (Math.abs(cross) < 1 && dot > 0) path.splice(i, 1)
    }
    return { ...base, shape, points: path, size: w }
  }
  /**
   * A door sits on the nearest grid line where it fits. Best is an opening: floor on both sides of
   * the door and rock at both ends (across a passage, or where a passage meets a room). Next best is
   * a room's wall (floor on one side only, like a building's outer wall). Failing both, the nearest line.
   */
  const snapDoor = (p: Point, size: number, d: Drawing = drawing): { at: Point; turn: number } => {
    if (d.grid !== 'square') return { at: p, turn: 0 }
    const off = Math.max(1, Math.round(size / gs)) % 2 ? gs / 2 : 0
    const across: { at: Point; turn: number } = { at: [Math.round((p[0] - off) / gs) * gs + off, Math.round(p[1] / gs) * gs], turn: 0 }
    const down: { at: Point; turn: number } = { at: [Math.round(p[0] / gs) * gs, Math.round((p[1] - off) / gs) * gs + off], turn: 90 }
    const inRoom = roomTest(d, W, H)
    if (inRoom) {
      const h = gs / 2
      // just past each end of the door, a quarter square beyond its jambs; a wall there on either side
      // of the line counts (where a passage meets a room, the room's floor is on one side of it)
      const end = size / 2 + gs / 4
      const q = gs / 4
      const rock = (x: number, y: number, dx: number, dy: number) => !inRoom(x + dx, y + dy) || !inRoom(x - dx, y - dy)
      const opening = ({ at: [x, y], turn }: { at: Point; turn: number }) =>
        turn === 0
          ? inRoom(x, y - h) && inRoom(x, y + h) && rock(x - end, y, 0, q) && rock(x + end, y, 0, q)
          : inRoom(x - h, y) && inRoom(x + h, y) && rock(x, y - end, q, 0) && rock(x, y + end, q, 0)
      const openAcross = opening(across)
      const openDown = opening(down)
      if (openAcross !== openDown) return openAcross ? across : down
      const wallAcross = inRoom(across.at[0], across.at[1] - h) !== inRoom(across.at[0], across.at[1] + h)
      const wallDown = inRoom(down.at[0] - h, down.at[1]) !== inRoom(down.at[0] + h, down.at[1])
      if (!openAcross && wallAcross !== wallDown) return wallAcross ? across : down
    }
    return Math.abs(p[1] - across.at[1]) <= Math.abs(p[0] - down.at[0]) ? across : down
  }
  /**
   * A gatehouse or wall tower sits on the nearest town wall, if one is close: turned to run along it,
   * with its outer side facing out of the town.
   */
  const snapToWall = (p: Point): { at: Point; turn: number } | undefined => {
    let best: { at: Point; ang: number; dist: number; wall: Point[] } | undefined
    for (const s of drawing.shapes) {
      if (s.kind !== 'line' || s.style !== 'townwall') continue
      for (let i = 1; i < s.points.length; i++) {
        const [a, b] = [s.points[i - 1], s.points[i]]
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
        const len2 = dx * dx + dy * dy || 1
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
        const at: Point = [a[0] + dx * t, a[1] + dy * t]
        const dist = Math.hypot(p[0] - at[0], p[1] - at[1])
        if (!best || dist < best.dist) best = { at, ang: Math.atan2(dy, dx), dist, wall: s.points }
      }
    }
    if (!best || best.dist > Math.max(6 * townWallHalf(drawing), piece.size)) return undefined
    // outside is the side away from what the wall closes round (it's drawn clockwise if the area is positive)
    let area = 0
    best.wall.forEach((a, i) => {
      const b = best!.wall[(i + 1) % best!.wall.length]
      area += a[0] * b[1] - b[0] * a[1]
    })
    const turn = ((best.ang + (area > 0 ? 0 : Math.PI)) * 180) / Math.PI
    return { at: best.at, turn: Math.round(((turn % 360) + 360) % 360) }
  }

  /** Whether the chosen piece snaps into a wall: a door on a battle map, a gatehouse or wall tower on a town wall. */
  const snapsAlone = () => !piece.mix.length && ((battle && isDoor(piece.asset)) || (city && WALL_PIECES.includes(piece.asset)))
  /** Where a door, gatehouse or wall tower clicked at p lands, and how it's turned; nothing if it doesn't snap there. */
  const snapPlace = (p: Point): { at: Point; turn: number } | undefined => {
    if (!snapsAlone() || !onMap(p)) return undefined
    const extra = typeof piece.turn === 'number' ? piece.turn : 0
    if (city) {
      const wall = snapToWall(p)
      return wall && onMap(wall.at) ? { at: wall.at, turn: (wall.turn + extra) % 360 } : undefined
    }
    // a secret door goes into the wall players see
    const snap = snapDoor(p, piece.size, piece.asset === 'gm-secret-door' ? forPlayers(drawing) : drawing)
    let turn = (snap.turn + extra) % 360
    // doors open into the room, never into solid rock
    const inRoom = roomTest(drawing, W, H)
    const a = (turn * Math.PI) / 180
    const [dx, dy] = [-Math.sin(a) * gs * 0.4, Math.cos(a) * gs * 0.4]
    if (inRoom && !inRoom(snap.at[0] + dx, snap.at[1] + dy) && inRoom(snap.at[0] - dx, snap.at[1] - dy)) turn = (turn + 180) % 360
    return { at: snap.at, turn }
  }
  /** A faint outline of where a snapping piece will land, under the pointer. */
  const ghostRef = useRef<SVGPathElement>(null)
  const showGhost = (p?: Point) => {
    const ghost = ghostRef.current
    if (!ghost) return
    const snap = p && snapPlace(p)
    ghost.style.display = snap ? 'inline' : 'none'
    if (!snap) return
    const variant = typeof piece.variant === 'number' ? piece.variant : 0
    const outline = pieceOutline({ id: 'ghost', asset: piece.asset, at: snap.at, size: piece.size, seed: 1, variant, flip: false, turn: snap.turn })
    ghost.setAttribute('d', `M${outline.map(([x, y]) => `${x} ${y}`).join(' L')} Z`)
  }

  /** Two fingers between them: the point halfway, and how far apart they are. */
  const twoFingers = (): { mid: Point; dist: number } => {
    const [a, b] = [...pointers.current.values()].map((x) => x.at)
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }
  }
  /** Drops the stroke under way without keeping any of it (a second finger came down to zoom). */
  const abandonGesture = () => {
    const g = gesture.current
    gesture.current = undefined
    dropDrag()
    window.clearInterval(scatterTimer.current)
    setDraft([])
    setRoomDraft(undefined)
    setBox(undefined)
    if (g && (g.kind === 'scatter' || g.kind === 'erase' || g.kind === 'move' || g.kind === 'tiles')) setDrawing(g.before)
  }

  /** The Walls tool: builds (or takes away) wall on these squares, and shows it straight away. */
  const paintTiles = (g: { before: Drawing; tiles: Record<string, string> }, squares: [number, number][]) => {
    let changed = false
    for (const [c, r] of squares) {
      if (c < 0 || r < 0 || c * gs >= W || r * gs >= H) continue
      const key = tileKey(c, r)
      if (tileBrush.mode === 'remove') {
        if (g.tiles[key]) {
          delete g.tiles[key]
          changed = true
        }
      } else if (tileBrush.set && tileSet(g.tiles[key] ?? '') !== tileBrush.set) {
        g.tiles[key] = tileBrush.set
        changed = true
      }
    }
    if (changed) setDrawing({ ...g.before, tiles: { ...g.tiles } })
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    // the first finger (or any mouse press) starts afresh, so a lost "finger up" can't get stuck
    if (e.isPrimary) pointers.current.clear()
    // (a second finger while a bend is dragged does nothing)
    if (bending.start.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { at: [e.clientX, e.clientY], touch: e.pointerType === 'touch' })
    if (pointers.current.size > 1) {
      // two fingers: pinch to zoom and drag to move about; any other extra touch (a palm, say) is ignored
      const all = [...pointers.current.values()]
      if (pointers.current.size === 2 && all.every((x) => x.touch) && gesture.current?.kind !== 'pinch') {
        abandonGesture()
        gesture.current = { kind: 'pinch', view, ...twoFingers() }
      }
      return
    }
    owner.current = e.pointerId
    const p = toMap(e)
    const hit = shapeAt(e.target)
    if (tool === 'hand' || e.button === 1 || spaceDown.current) {
      gesture.current = { kind: 'pan', client: [e.clientX, e.clientY], view }
    } else if (tool === 'line' || tool === 'land' || tool === 'coast' || tool === 'label') {
      if ((tool === 'land' || tool === 'coast') && shut('land')) return
      if (tool === 'line' && shut(lineStyle === 'river' ? 'rivers' : 'paths')) return
      if (tool === 'label' && shut('labels')) return
      gesture.current = { kind: 'draw', points: [p] }
      setDraft([p])
    } else if (tool === 'tiles') {
      if (!onMap(p) || shut('paths')) return
      const tiles = drawing.tiles ?? {}
      const c = Math.floor(p[0] / gs)
      const r = Math.floor(p[1] / gs)
      const here = tiles[tileKey(c, r)]
      if (tileBrush.mode === 'door' || tileBrush.mode === 'broken') {
        // a doorway or broken stretch goes into a straight run of wall that's already there; clicking one again takes it out
        if (!here) return toast(forDevice('Click a square of wall to put a doorway or a broken stretch in it.'))
        if (!markFits(tiles, c, r)) return toast('Doorways and broken stretches go in a straight run of wall, not at a corner or crossing.')
        const mark = tileMark(here) === tileBrush.mode ? undefined : tileBrush.mode
        commit({ ...drawing, tiles: { ...tiles, [tileKey(c, r)]: tileValue(tileSet(here), mark) } })
        return
      }
      if (tileBrush.mode === 'build' && !tileBrush.set) return toast('Pick a wall or fence first.')
      const g = { kind: 'tiles' as const, before: drawing, tiles: { ...tiles }, last: p }
      gesture.current = g
      paintTiles(g, [[c, r]])
    } else if (tool === 'room') {
      if (shut('paths')) return
      gesture.current = { kind: 'room', points: [p] }
      setRoomDraft(roomOf([p, p]))
    } else if (tool === 'stamp') {
      if (!Atlas.assets[piece.asset] || shut('objects')) return
      // a door, gatehouse or wall tower goes in one at a time, into its wall
      const snap = snapPlace(p)
      if (snap) {
        const { turn: _, ...rest } = makePiece(p, { asset: piece.asset, size: piece.size }) as Extract<Shape, { kind: 'asset' }>
        commit({ ...drawing, shapes: [...drawing.shapes, { ...rest, at: snap.at, ...(snap.turn ? { turn: snap.turn } : {}) }] })
        return
      }
      // (a gatehouse clicked away from any town wall is placed like any other piece; a door off the map is not)
      if (snapsAlone() && isDoor(piece.asset)) return
      // a click off the edge places nothing, but holding and dragging onto the map still scatters
      const placed = onMap(p) ? [makePiece(p)] : []
      gesture.current = { kind: 'scatter', before: drawing, placed, start: p, at: p, t0: performance.now(), moved: false, fits: scatterFits() }
      if (placed.length) setDrawing({ ...drawing, shapes: [...drawing.shapes, ...placed] })
      window.clearInterval(scatterTimer.current)
      scatterTimer.current = window.setInterval(scatterTick, 45)
    } else if (tool === 'erase') {
      // drag across several things to erase them all in one go
      const g = { kind: 'erase' as const, before: drawing, ids: new Set<string>(), strokes: isStrokeHit(e.target) }
      gesture.current = g
      eraseAt(g, e.target)
    } else if (tool === 'select') {
      const now = picked.length ? picked : selectedId ? [selectedId] : []
      const adding = several || e.shiftKey || e.ctrlKey || e.metaKey
      if (adding && hit) {
        // adds the thing; one already picked is dragged with the rest, or taken out again if it's only clicked
        const next = now.includes(hit) ? now : [...now, hit]
        pick(next)
        gesture.current = { kind: 'move', ids: next, start: p, before: drawing, moved: false, drop: now.includes(hit) ? hit : undefined }
      } else if (adding) {
        gesture.current = { kind: 'box', start: p, base: now }
        setBox({ a: p, b: p })
      } else if (hit && picked.includes(hit)) {
        gesture.current = { kind: 'move', ids: picked, start: p, before: drawing, moved: false }
      } else {
        pick(hit ? [hit] : [])
        if (hit) gesture.current = { kind: 'move', ids: [hit], start: p, before: drawing, moved: false }
        else gesture.current = { kind: 'pan', client: [e.clientX, e.clientY], view }
      }
    }
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const g = gesture.current
    const finger = pointers.current.get(e.pointerId)
    if (finger) finger.at = [e.clientX, e.clientY]
    if (g?.kind === 'pinch') {
      if (pointers.current.size < 2) return
      const { mid, dist } = twoFingers()
      const box = svgRef.current!.getBoundingClientRect()
      const k0 = g.view.w / canvas.w
      // the map point that was between the fingers stays between them
      const at: Point = [g.view.x + (g.mid[0] - box.left) * k0, g.view.y + (g.mid[1] - box.top) * k0]
      const w = Math.min(W * 3, Math.max(W / 20, (g.view.w * g.dist) / dist))
      const k = w / canvas.w
      setView({ x: at[0] - (mid[0] - box.left) * k, y: at[1] - (mid[1] - box.top) * k, w, h: g.view.h * (w / g.view.w) })
      return
    }
    if (g && e.pointerId !== owner.current) return
    if (tool === 'stamp' && (!g || g.kind === 'scatter')) {
      // a piece that snaps into a wall shows where it will land instead of the scatter ring
      const at = toMap(e)
      const snaps = !g && snapsAlone()
      showRing(snaps ? undefined : at)
      showGhost(snaps ? at : undefined)
    }
    if (!g) return
    if (g.kind === 'erase') {
      eraseAt(g, document.elementFromPoint(e.clientX, e.clientY) ?? e.target)
      return
    }
    if (g.kind === 'scatter') {
      g.at = toMap(e)
      if (Math.hypot(g.at[0] - g.start[0], g.at[1] - g.start[1]) > 6 * unitsPerPixel()) g.moved = true
      return
    }
    if (g.kind === 'tiles') {
      const at = toMap(e)
      paintTiles(g, squaresAlong(g.last, at, gs))
      g.last = at
      return
    }
    if (g.kind === 'pan') {
      const k = g.view.w / canvas.w
      setView({ ...g.view, x: g.view.x - (e.clientX - g.client[0]) * k, y: g.view.y - (e.clientY - g.client[1]) * k })
      return
    }
    const p = toMap(e)
    if (g.kind === 'draw') {
      const last = g.points[g.points.length - 1]
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3 * unitsPerPixel()) return
      g.points.push(p)
      setDraft([...g.points])
    } else if (g.kind === 'room') {
      const last = g.points[g.points.length - 1]
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3 * unitsPerPixel()) return
      g.points.push(p)
      setRoomDraft(roomOf(roomBrush.shape === 'rect' || roomBrush.shape === 'round' ? [g.points[0], p] : g.points))
    } else if (g.kind === 'box') {
      setBox({ a: g.start, b: p })
    } else if (g.kind === 'move') {
      let dx = p[0] - g.start[0]
      let dy = p[1] - g.start[1]
      if (!g.moved && Math.hypot(dx, dy) > 4 * unitsPerPixel()) {
        g.moved = true
        // pieces and labels alone are drawn over the map as they move (drawDrag), and the drawing changes once, when they're let go
        g.alone = g.ids.every((id) => g.before.shapes.some((s) => s.id === id && (s.kind === 'asset' || s.kind === 'stamp' || s.kind === 'label')))
      }
      // several things only start to move once the drag is clearly a drag, so a click to add or take out one doesn't nudge the lot
      if ((g.ids.length > 1 || g.drop) && !g.moved) return
      const ids = new Set(g.ids)
      // rooms move a whole square at a time when they snap to the squares, so their walls stay on the grid lines (and what's picked with them keeps its place beside them)
      if (snapping && g.before.rooms?.some((r) => ids.has(r.id))) [dx, dy] = [Math.round(dx / gs) * gs, Math.round(dy / gs) * gs]
      const next = dx || dy ? shiftThings(g.before, ids, dx, dy) : g.before
      if (g.alone) drawDrag(next, g.ids)
      else setDrawing(next)
    }
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    // a lifted finger ends a pinch; the other one does nothing until it's lifted too
    if (g?.kind === 'pinch') {
      gesture.current = undefined
      return
    }
    if (e.pointerId !== owner.current) return
    owner.current = undefined
    gesture.current = undefined
    window.clearInterval(scatterTimer.current)
    if (!g) return
    if (g.kind === 'scatter') {
      if (g.placed.length) commit({ ...g.before, shapes: [...g.before.shapes, ...g.placed] }, g.before)
      // one town or landmark clicked onto a world map: ask what place it is
      const one = g.placed.length === 1 && !g.moved ? g.placed[0] : undefined
      if (one?.kind === 'asset' && !top && !gmOnly(one) && PLACES.includes(Atlas.assets[one.asset]?.category ?? '') && askOnPlace()) afterTap(e, () => setAskingPiece(one.id))
      return
    }
    if (g.kind === 'tiles') {
      if (JSON.stringify(g.tiles) !== JSON.stringify(g.before.tiles ?? {})) commit({ ...g.before, tiles: g.tiles }, g.before)
      else setDrawing(g.before)
      return
    }
    if (g.kind === 'erase') {
      if (g.ids.size) {
        commit(without(g.before, g.ids), g.before)
        if (selectedId && g.ids.has(selectedId)) setSelectedId(undefined)
        if (picked.some((id) => g.ids.has(id))) pick(picked.filter((id) => !g.ids.has(id)))
      }
      return
    }
    if (g.kind === 'room') {
      setRoomDraft(undefined)
      const room = roomOf(roomBrush.shape === 'rect' || roomBrush.shape === 'round' ? [g.points[0], g.points[g.points.length - 1]] : g.points)
      if (room) commit({ ...drawing, rooms: [...(drawing.rooms ?? []), room] })
      return
    }
    if (g.kind === 'draw') {
      if (outlining) {
        // a press puts down a corner (on the first one, it closes the shape); a drag draws the outline by hand
        setDraft([])
        const by = g.points.length > 1 ? simplify(g.points, 1.5 * unitsPerPixel()) : [g.points[0]]
        const [first] = corners
        const back = (q: Point) => corners.length > 2 && Math.hypot(q[0] - first[0], q[1] - first[1]) < cornerReach
        if (!corners.length && by.length > 2) fillShape(by)
        else if (back(by[by.length - 1])) fillShape([...corners, ...by.slice(0, -1)])
        else {
          // (the second press of a double click is not another corner)
          const last = corners[corners.length - 1]
          setCorners([...corners, ...by.filter((q, n) => n || !last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 4 * unitsPerPixel())])
        }
        return
      }
      // walls are straight runs between corners, so a wobbly hand is evened out more
      const straight = tool === 'line' && STRAIGHT.includes(lineStyle)
      const pts = simplify(g.points, (straight ? 6 : 1.5) * unitsPerPixel())
      // a town wall that ends near where it began closes the loop
      if (straight && lineStyle === 'townwall' && pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < Math.max(4 * townWallHalf(drawing), 24 * unitsPerPixel()))
        pts[pts.length - 1] = pts[0]
      setDraft([])
      if (tool === 'land' && top) {
        const inside = groundBrush.inside && !!drawing.rooms?.length
        const stroke = { id: newId(), ground: groundBrush.ground, size: groundBrush.size, points: pts.length > 1 ? pts : [g.points[0]], ...(inside ? { inside } : {}) }
        // underground, ground painted only on the rock round the rooms wouldn't show at all
        const floor = floorTest(drawing, W, H)
        const r = stroke.size / 2
        const shows = drawing.outside !== 'rock' || g.points.some(([x, y]) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dy]) => floor(x + dx, y + dy)))
        if (!shows) toast('That’s all solid rock, so there’s nothing to paint: dig out a room with the Rooms tool first, then paint its floor.')
        else commit({ ...drawing, ground: [...(drawing.ground ?? []), stroke] })
      } else if (tool === 'land' || tool === 'coast') {
        const stroke = { id: newId(), mode: brush.mode, size: brush.size, points: pts.length > 1 ? pts : [g.points[0]] }
        commit({ ...drawing, land: [...(drawing.land ?? []), stroke] })
      }
      if (tool === 'label') {
        let len = 0
        for (let i = 1; i < g.points.length; i++) len += Math.hypot(g.points[i][0] - g.points[i - 1][0], g.points[i][1] - g.points[i - 1][1])
        if (len < 12 * unitsPerPixel()) afterTap(e, () => void addLabel(g.points[0]))
        else afterTap(e, () => void addLabel(g.points[Math.floor(g.points.length / 2)], simplify(g.points, 3 * unitsPerPixel())))
      }
      if (tool === 'line' && pts.length >= 2) {
        const way = wayOf(lineStyle, drawing)
        const extra = way ? { width: Math.round((lineOpts.ft[way] / 5) * gs) } : lineStyle === 'townwall' && lineOpts.towers ? { towers: lineOpts.towers } : {}
        commit({ ...drawing, shapes: [...drawing.shapes, { id: newId(), kind: 'line', style: lineStyle, points: pts, smooth: !STRAIGHT.includes(lineStyle), ...extra }] })
      }
    } else if (g.kind === 'move') {
      const moved = g.alone ? (dragNow.current?.d ?? g.before) : drawing
      // (the pieces stay drawn where they were let go until the map is drawn again with them there)
      if (g.alone) {
        cancelAnimationFrame(dragFrame.current)
        dragFrame.current = 0
        dragNow.current = undefined
        if (moved === g.before) dropDrag()
      }
      if (moved !== g.before) commit(moved, g.before)
      else if (g.drop && !g.moved) pick(g.ids.filter((id) => id !== g.drop))
    } else if (g.kind === 'box') {
      setBox(undefined)
      const end = toMap(e)
      const [x0, x1] = [Math.min(g.start[0], end[0]), Math.max(g.start[0], end[0])]
      const [y0, y1] = [Math.min(g.start[1], end[1]), Math.max(g.start[1], end[1])]
      // a click on nothing (no box to speak of) changes nothing: Esc, or a plain click, lets go of what's picked
      if (x1 - x0 < 6 * unitsPerPixel() && y1 - y0 < 6 * unitsPerPixel()) return
      // A piece or a label is in the box when its middle is. A room, a line or a painted area has to lie
      // wholly inside it, so a box drawn round the furniture doesn't take the room, the street or the
      // town wall along with it. The broad strokes of ground are never boxed.
      const small = new Set(drawing.shapes.filter((s) => s.kind === 'asset' || s.kind === 'stamp' || s.kind === 'label').map((s) => s.id))
      const within = (p: DOMPoint) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1
      const inside = [...(svgRef.current?.querySelectorAll<SVGGraphicsElement>('[data-id]:not(.hit-stroke)') ?? [])].flatMap((el) => {
        const id = el.getAttribute('data-id')!
        const b = el.getBBox()
        const m = el.transform?.baseVal.consolidate()?.matrix
        const at = (x: number, y: number) => (m ? new DOMPoint(x, y).matrixTransform(m) : new DOMPoint(x, y))
        const ok = small.has(id)
          ? within(at(b.x + b.width / 2, b.y + b.height / 2))
          : within(at(b.x, b.y)) && within(at(b.x + b.width, b.y)) && within(at(b.x, b.y + b.height)) && within(at(b.x + b.width, b.y + b.height))
        return ok ? [id] : []
      })
      pick([...new Set([...g.base, ...inside])])
    }
  }

  /** Zooms by k (under 1 is closer), keeping the map point (mx, my) where it is on screen. */
  const zoomAt = (mx: number, my: number, k: number) => {
    const w = Math.min(W * 3, Math.max(W / 20, view.w * k))
    const ratio = w / view.w
    setView({ x: mx - (mx - view.x) * ratio, y: my - (my - view.y) * ratio, w, h: view.h * ratio })
  }
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const [mx, my] = toMap(e)
    zoomAt(mx, my, Math.exp(e.deltaY * 0.0015))
  }
  const zoomBy = (k: number) => zoomAt(view.x + view.w / 2, view.y + view.h / 2, k)

  const fit = () => fitView(canvas.w, canvas.h)
  const selected = drawing.shapes.find((s) => s.id === selectedId)
  const selectedStroke: Stroke | undefined = selectedId
    ? (drawing.rooms?.find((r) => r.id === selectedId) ?? drawing.ground?.find((g) => g.id === selectedId) ?? drawing.land?.find((l) => l.id === selectedId))
    : undefined
  const outline = outlining ? [...corners, ...draft] : []
  const draftPath = !outlining && draft.length > 1 ? pathFor(draft, false, tool !== 'line' || !STRAIGHT.includes(lineStyle)) : ''
  const sc = canvas.w / view.w
  const toggleLayer = (key: 'hidden' | 'locked', id: LayerId) => {
    const list = drawing[key] ?? []
    // what's picked may be on that layer, and a locked or hidden thing mustn't move with the rest
    if (picked.length) pick([])
    commit({ ...drawing, [key]: list.includes(id) ? list.filter((l) => l !== id) : [...list, id] })
  }
  // The id is escaped for CSS: it comes from the drawing, which may have come from someone else.
  const selectionStyle = (picked.length ? picked : selectedId ? [selectedId] : [])
    .map((id) => {
      const sel = CSS.escape(id)
      return `[data-id="${sel}"] { stroke: var(--pick); stroke-opacity: .5; } rect.hit-box[data-id="${sel}"] { stroke-opacity: 1; stroke-width: ${2 * upp}; stroke-dasharray: ${6 * upp} ${4 * upp}; fill: color-mix(in srgb, var(--pick) 8%, transparent); } .hit-room:is(rect, ellipse)[data-id="${sel}"] { stroke-opacity: 1; stroke-width: 3px; stroke-dasharray: 8 5; fill: color-mix(in srgb, var(--pick) 12%, transparent); }`
    })
    .join(' ')
  // What's picked that is still on the map (an Undo can take a picked thing away), and the part of it that can be copied or saved.
  const pickedSet = new Set(picked)
  const pickedHere = picked.filter((id) => isOn(drawing, id))
  const pickedShapes = drawing.shapes.filter((s) => pickedSet.has(s.id))
  const scene: Scene = drawing.scene ?? 'world'
  const allGroups = groupsOf(world ?? undefined)
  const placeGroup = async (g: PieceGroup) => {
    const at: Point = [Math.min(W, Math.max(0, view.x + view.w / 2)), Math.min(H, Math.max(0, view.y + view.h / 2))]
    const all = groupOnto(g, at)
    // pieces from a map pack are only known to the app once their pictures have been fetched
    await ensurePackArt({ ...drawing, shapes: all }).catch(() => [])
    const shapes = all.filter((s) => s.kind !== 'asset' || !!Atlas.assets[s.asset])
    if (!shapes.length) return toast('Couldn’t get that group’s pieces. They come from a map pack: check you are online and the pack is still in this world.')
    if (shapes.length < all.length) toast(`${all.length - shapes.length} of its pieces come from a map pack that couldn’t be fetched, so they were left out.`)
    // the map may have changed while the pictures came
    const now = undoNow.current.drawing
    commit({ ...now, shapes: [...now.shapes, ...shapes] }, now)
    setTool('select')
    pick(shapes.map((s) => s.id))
  }
  const groupsFull = allGroups.length >= GROUPS_MOST
  // The folded sheet's strip names the piece in hand, with its picture: the one picked on the map, or the one Place will put down (6.2a).
  const handPiece = pickedHere.length > 1 ? undefined : selected ? (selected.kind === 'asset' ? selected.asset : undefined) : !selectedStroke && tool === 'stamp' ? piece.asset : undefined
  const handLabel = handPiece ? Atlas.assets[handPiece]?.label : undefined
  const stripPiece = handPiece && handLabel ? { asset: handPiece, words: !selected && piece.mix.length ? `${handLabel} and ${piece.mix.length} more` : handLabel } : undefined

  return (
    <div className={`map-page builder${TOOLS.length > 8 ? ' many-tools' : ''}`}>
      <div className="map-toolbar builder-bar">
        <Link to={`${worldPath(worldId)}/maps/${map.id}`}>← Done</Link>
        <BuilderMenuButton />
        <strong role="heading" aria-level={1}>{map.name}</strong>
        {saveError && !saved ? (
          <span className="error small" role="alert">
            Couldn’t save: {saveError} Your drawing is still here.{' '}
            <button className="small" onClick={retrySave}>
              Try again
            </button>
          </span>
        ) : (
          <span className="muted small" title={saved && behind ? 'Some map pieces couldn’t be downloaded (offline?), so the map’s picture still shows the drawing from before. It’s redrawn when they can be.' : undefined}>
            {saved ? (behind ? 'Saved (the picture updates once its pieces download)' : 'Saved') : 'Saving…'}
          </span>
        )}
        <div className={`row builder-actions ${menu ? 'menu-open' : ''}`}>
          <button onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
            ↶ <span className="action-word">Undo</span>
          </button>
          <button onClick={redo} disabled={!future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            ↷ <span className="action-word">Redo</span>
          </button>
          <button className="phone-only builder-menu-button" aria-expanded={menu} aria-label="More: zoom, fit, export, versions" onClick={() => setMenu(!menu)}>
            <Ico as={DotsThreeOutline} size="1.3em" />
          </button>
          <div className="builder-menu" onClick={() => setMenu(false)}>
          <button onClick={() => zoomBy(0.8)} title="Zoom in (you can also scroll, or pinch with two fingers)" aria-label="Zoom in">
            +<span className="phone-only"> Zoom in</span>
          </button>
          <button onClick={() => zoomBy(1.25)} title="Zoom out" aria-label="Zoom out">
            −<span className="phone-only"> Zoom out</span>
          </button>
          <button onClick={fit}>⤢ Fit</button>
          <button onClick={() => setExporting(true)} title="Download as a picture or a virtual tabletop file">
            ⤓ Export
          </button>
          <button onClick={() => setVersions(true)} title="Earlier versions of this map, to name or restore">
            <Ico as={ClockCounterClockwise} /> Versions
          </button>
          <button
            className="phone-only"
            onClick={() => {
              setSheet(true)
              window.setTimeout(() => document.querySelector('.builder-panel .map-layers')?.scrollIntoView({ block: 'start' }), 50)
            }}
          >
            <Ico as={StackSimple} /> Layers and map settings
          </button>
          </div>
        </div>
      </div>
      {versions && (
        <MapVersions
          map={map}
          drawing={drawing}
          onClose={() => setVersions(false)}
          onRestore={async (v) => {
            // The drawing as it is now is kept first, so a restore can itself be undone (Undo, or Versions
            // again). Nothing older is dropped for it, so trying versions one by one loses none.
            await keepMapVersion(map, drawing, undefined, true)
            await restorePiecePins(v)
            commit(structuredClone(v.drawing))
            toast(`Restored the version from ${new Date(v.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${v.name ? ` (“${v.name}”)` : ''}.`)
          }}
        />
      )}
      {exporting && <ExportMap mapId={map.id} fog={map.fog?.on ? map.fog : undefined} name={map.name} drawing={drawing} width={W} height={H} onClose={() => setExporting(false)} />}
      <div className="map-body">
        <div className="builder-tools">
          {TOOLS.map((t) => (
            <button key={t.id} className={tool === t.id ? 'on' : ''} aria-pressed={tool === t.id} title={`${forDevice(t.hint)} (key: ${TOOL_KEYS[t.id]})`} aria-keyshortcuts={TOOL_KEYS[t.id]} onClick={() => setTool(t.id)}>
              <span className="tool-icon">
                <Ico as={t.icon} />
              </span>
              <span className="tool-label">{t.label}</span>
            </button>
          ))}
        </div>
        <div className="builder-stage">
          <canvas
            ref={artRef}
            className="builder-art"
            aria-hidden
            style={{ width: W * sc, height: H * sc, transform: `translate(${-view.x * sc}px, ${-view.y * sc}px)` }}
          />
          <div className="builder-art" aria-hidden style={{ width: W * sc, height: H * sc, transform: `translate(${-view.x * sc}px, ${-view.y * sc}px)` }}>
            <canvas ref={dragRef} width={0} height={0} style={{ position: 'absolute', willChange: 'transform' }} />
          </div>
          <svg
            ref={svgRef}
            className={`builder-canvas tool-${tool}`}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            preserveAspectRatio="none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => {
              showRing()
              showGhost()
            }}
            onWheel={onWheel}
          >
            <HitLayer drawing={drawing} W={W} H={H} />
            {selectionStyle && <style>{selectionStyle}</style>}
            {box && (
              <rect className="pick-box" x={Math.min(box.a[0], box.b[0])} y={Math.min(box.a[1], box.b[1])} width={Math.abs(box.b[0] - box.a[0])} height={Math.abs(box.b[1] - box.a[1])} fill="color-mix(in srgb, var(--pick) 10%, transparent)" stroke="var(--pick)" strokeWidth={1.5 * upp} strokeDasharray={`${5 * upp} ${4 * upp}`} pointerEvents="none" />
            )}
            <rect width={W} height={H} fill="none" stroke="#000" strokeOpacity={0.4} strokeWidth={2 * upp} pointerEvents="none" />
            {tool === 'stamp' && (
              <circle ref={ringRef} className="scatter-ring" r={spray.spread} fill="none" stroke="var(--gm-mark)" strokeOpacity={0.7} strokeWidth={1.5 * upp} strokeDasharray={`${5 * upp} ${4 * upp}`} pointerEvents="none" />
            )}
            {tool === 'stamp' && (
              <path ref={ghostRef} className="snap-ghost" fill="color-mix(in srgb, var(--gm-mark) 30%, transparent)" stroke="var(--gm-mark)" strokeWidth={1.5 * upp} strokeDasharray={`${4 * upp} ${3 * upp}`} pointerEvents="none" style={{ display: 'none' }} />
            )}
            {waiting && !seePlayers && <Waiting marks={waiting} drawing={drawing} upp={upp} room={(r) => <RoomPreview room={r} upp={upp} />} />}
            {roomDraft && <RoomPreview room={roomDraft} upp={upp} />}
            {outline.length > 0 && <OutlinePreview points={outline} corners={corners} mode={brush.mode} upp={upp} />}
            <BendDots b={bending} />
            {draftPath &&
              (tool === 'coast' ? (
                <path
                  d={draftPath}
                  fill="none"
                  stroke={brush.mode === 'water' ? 'rgba(80,140,190,.45)' : 'color-mix(in srgb, var(--gm-mark) 45%, transparent)'}
                  strokeWidth={brush.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ) : tool === 'line' && wayOf(lineStyle, drawing) ? (
                <path d={draftPath} fill="none" stroke={lineStyle === 'river' ? '#6fa3c4' : 'var(--gm-mark)'} strokeOpacity={0.45} strokeWidth={(lineOpts.ft[wayOf(lineStyle, drawing)!] / 5) * gs} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
              ) : tool === 'land' ? (
                <path
                  d={draftPath}
                  fill="none"
                  stroke={top ? groundColour(groundBrush.ground, tintOf(drawing)) : brush.mode === 'water' ? 'rgba(80,140,190,.45)' : 'color-mix(in srgb, var(--gm-mark) 45%, transparent)'}
                  strokeOpacity={top ? 0.6 : undefined}
                  strokeWidth={top ? groundBrush.size : brush.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ) : (
                <path
                  d={draftPath}
                  fill="none"
                  stroke="var(--gm-mark)"
                  strokeWidth={2 * upp}
                  strokeDasharray={`${6 * upp} ${4 * upp}`}
                  pointerEvents="none"
                />
              ))}
          </svg>
          {outlining && corners.length > 0 && (
            <DrawBar label="The shape you are drawing" words={corners.length < 3 ? `${corners.length === 1 ? '1 corner' : '2 corners'}. ${forDevice('Click the next one.')}` : `${corners.length} corners`}>
              <button type="button" className="primary" disabled={corners.length < 3} onClick={() => fillShape(corners)}>
                Fill it
              </button>
              <button type="button" onClick={() => setCorners(corners.slice(0, -1))}>
                Take back a corner
              </button>
              <button type="button" onClick={() => setCorners([])}>
                Cancel
              </button>
            </DrawBar>
          )}
          <BendBar b={bending} />
          {seePlayers && hasSecrets(drawing) && (
            // (a secret room dug now would vanish at once, with nothing to say why: MAPSBUILD-31)
            <p className="builder-copy">
              {words.building ? 'The public copy: what is private isn’t drawn.' : 'The players’ copy: what is GM only isn’t drawn.'}{' '}
              <button type="button" className="small" onClick={() => setSeePlayers(false)}>
                Back to mine
              </button>
            </p>
          )}
        </div>
        {askedPiece && (
          <PlacePrompt
            worldId={worldId}
            map={map}
            entities={allEntities}
            maps={allMaps}
            pins={stored}
            kind={Atlas.assets[askedPiece.asset]?.label ?? 'piece'}
            plain="Leave it unlinked"
            onClose={() => setAskingPiece(undefined)}
            onDone={async (choice) => {
              setAskingPiece(undefined)
              const pinId = await linkPiece(askedPiece, choice)
              const name = choice.entity?.name ?? choice.map?.name ?? 'It'
              // a map made just now is drawn straight away (this one is saved on the way out)
              if (choice.drawn && choice.map) navigate(`${worldPath(worldId)}/maps/${choice.map.id}/draw`, { state: { fresh: true } })
              else toast(`“${name}” is linked: ${forDevice('click')} it on the map to open it (${words.building ? 'Private' : 'GM only'} for now).`, () => db.pins.delete(pinId))
            }}
          />
        )}
        <aside className={`map-panel builder-panel ${sheet ? 'sheet-open' : ''}`}>
          <button ref={sheetHandle} className="phone-only sheet-handle" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>
            {stripPiece ? (
              <span className="sheet-piece">
                <PieceThumb asset={stripPiece.asset} look={drawing.look} biome={drawing.biome} colours={drawing.colours} px={36} />
                <span>{stripPiece.words}</span>
              </span>
            ) : (
              <span>{pickedHere.length > 1 ? `${pickedHere.length} things picked` : selected || selectedStroke ? 'The piece you picked' : (TOOLS.find((t) => t.id === tool)?.label ?? 'Tool')}</span>
            )}
            <span className="muted small">{sheet ? 'Hide' : 'Options'}</span>
            <Ico as={sheet ? CaretDown : CaretUp} />
          </button>
          <div className="small muted">
            Map builder <Help topic="mapBuilder" keep />
          </div>
          {pickedHere.length > 1 ? (
            <PickedPanel
              count={pickedHere.length}
              shapes={pickedShapes.length}
              onDuplicate={duplicatePicked}
              onDelete={removePicked}
              full={groupsFull}
              onSave={(name) => {
                if (groupsFull) return toast(`A world keeps ${GROUPS_MOST} saved groups. Remove one under Select, in Saved groups, to save another.`)
                const g = asGroup(name, scene, pickedShapes)
                void saveGroups(worldId, (list) => [g, ...list]).then(() => toast(`Saved “${g.name}”. Find it under Select, in Saved groups, on any ${scene === 'battle' ? 'battle map' : scene === 'city' ? 'town map' : 'world or region map'}.`))
              }}
              onClose={() => pick([])}
            />
          ) : selected ? (
            <ShapeProps
              shape={selected}
              bends={!!bendable}
              drawing={drawing}
              pin={piecePins.find((p) => p.pieceId === selected.id)}
              onLink={(entity) => {
                if (selected.kind === 'asset') void linkPiece(selected, { entity })
              }}
              onChange={(patch) => updateShape(selected.id, patch)}
              onReveal={battle ? () => revealDoor(selected.id) : undefined}
              onDelete={() => removeShape(selected.id)}
              onClose={() => setSelectedId(undefined)}
            />
          ) : selectedStroke ? (
            <StrokeProps
              stroke={selectedStroke}
              drawing={drawing}
              onChange={(patch) => updateStroke(selectedStroke.id, patch)}
              onDelete={() => removeShape(selectedStroke.id)}
              onClose={() => setSelectedId(undefined)}
            />
          ) : (
            <ToolOptions
              tool={tool}
              tools={TOOLS}
              drawing={drawing}
              W={W}
              H={H}
              {...{ lineStyle, setLineStyle, lineOpts, setLineOpts, labelText, setLabelText, labelSize, setLabelSize }}
              {...{ brush, setBrush, piece, setPiece, recent, spray, setSpray, labelFont, setLabelFont, groundBrush, setGroundBrush, roomBrush, setRoomBrush, tileBrush, setTileBrush, groundKits }}
              setOutside={(outside) => commit({ ...drawing, outside })}
              // (the sheet folds, so the map is there to place it on; its strip says which piece is ready)
              onPiecePicked={() => {
                if (!sheet) return
                setSheet(false)
                sheetHandle.current?.focus({ preventScroll: true })
              }}
            />
          )}
          {tool === 'select' && !selected && !selectedStroke && pickedHere.length < 2 && (
            <SelectOptions worldId={worldId} groups={allGroups.filter((g) => g.scene === scene)} others={allGroups.filter((g) => g.scene !== scene).length} several={several} setSeveral={setSeveral} onPlace={(g) => void placeGroup(g)}>
              <LinesList
                drawing={drawing}
                help={<Help topic="bendLines" keep />}
                onPick={(id) => {
                  pick([id])
                  setSheet(false)
                  firstDot(id)
                }}
              />
            </SelectOptions>
          )}
          <section className="map-layers">
            <h3>
              Layers <Help topic="mapLayers" />
            </h3>
            <table>
              <thead>
                <tr>
                  <th />
                  <th>Show</th>
                  <th>Lock</th>
                </tr>
              </thead>
              <tbody>
                {layersFor(drawing.scene).map((l) => (
                  <tr key={l.id}>
                    <td>{l.label}</td>
                    <td>
                      <label><input type="checkbox" aria-label={`Show ${l.label}`} checked={!drawing.hidden?.includes(l.id)} onChange={() => toggleLayer('hidden', l.id)} /></label>
                    </td>
                    <td>
                      <label><input type="checkbox" aria-label={`Lock ${l.label}`} checked={!!drawing.locked?.includes(l.id)} onChange={() => toggleLayer('locked', l.id)} /></label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hasSecrets(drawing) && (
              <label className="check">
                <input type="checkbox" checked={seePlayers} onChange={(e) => setSeePlayers(e.target.checked)} /> {words.building ? 'See the public copy' : 'See the players’ copy'} <Help topic="playersCopy" />
              </label>
            )}
          </section>
          <details className="map-settings" open>
            <summary>Drawing settings</summary>
            <div className="form">
              {under && (
                <p className="muted small">
                  Drawn on your picture: it stays underneath as it is, and everything here goes on top. <Help topic="drawOnPicture" />
                </p>
              )}
              <label>
                <span>
                  Kind of map <Help topic="mapScene" />
                </span>
                <select
                  value={drawing.scene ?? 'world'}
                  onChange={(e) => {
                    const scene = e.target.value as Scene
                    // some things only show on some kinds of map: say so before they seem to vanish
                    const lost = [
                      scene === 'battle' && drawing.land?.length ? (city ? 'coast' : 'land and coast') : '',
                      scene === 'world' && drawing.ground?.length ? 'painted ground' : '',
                      scene !== 'battle' && drawing.rooms?.length ? 'rooms and passages' : '',
                    ].filter(Boolean)
                    // a town's walls, towers and gates are drawn by the kind of map: on another kind they come out at another size (MAPSBUILD-30)
                    const walls = scene !== drawing.scene && drawing.shapes.some((s) => (s.kind === 'line' && s.style === 'townwall') || (s.kind === 'asset' && WALL_PIECES.includes(s.asset)))
                    const kind = scene === 'battle' ? 'battle map' : scene === 'city' ? 'town map' : 'world map'
                    // No question: the builder's Undo, or switching back, brings them back.
                    const resized = walls ? `The town walls and towers are drawn at another size on a ${kind}.` : ''
                    if (lost.length) toast(`Your ${lost.join(' and ')} won’t show on a ${kind}. They stay in the drawing, so switching back (or the builder’s Undo) brings them back. ${resized}`.trim())
                    else if (walls) toast(`${resized} Switching back, or the builder’s Undo, puts them right.`)
                    // on an uploaded picture the squares are the picture's own (Map settings › Squares), and there's no border
                    const own = map.grid?.size && map.grid.size > 0 ? map.grid.size : 70
                    commit(
                      under
                        ? { ...drawing, scene, grid: 'none', gridSize: scene === 'battle' ? own : scene === 'city' ? CITY_GRID : 70 }
                        : scene === 'battle'
                          ? { groundBase: 'grass', ...drawing, scene, grid: 'square', gridSize: 70, frame: false }
                          : scene === 'city'
                            ? { groundBase: 'grass', ...drawing, scene, grid: 'none', gridSize: CITY_GRID, frame: true }
                            : { ...drawing, scene, gridSize: drawing.scene === 'city' ? 70 : drawing.gridSize },
                    )
                    setTool(under ? 'stamp' : 'land')
                    setLineStyle(scene === 'battle' ? 'fence' : scene === 'city' ? 'street' : 'river')
                    setPiece(choose(firstPiece({ ...drawing, scene }), W, H, { scene, gridSize: scene === 'battle' ? 70 : scene === 'city' ? CITY_GRID : drawing.gridSize }))
                  }}
                >
                  <option value="world">World or region (side view)</option>
                  <option value="city">Town or city (from above)</option>
                  <option value="battle">Battle map or dungeon (5 ft squares)</option>
                </select>
              </label>
              <label>
                Look
                <select value={drawing.look ?? 'parchment'} onChange={(e) => commit({ ...drawing, look: e.target.value as Look })}>
                  {Object.entries(LOOKS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Biome (tints the coloured look)
                <select value={drawing.biome ?? 'temperate'} onChange={(e) => commit({ ...drawing, biome: e.target.value as Biome })}>
                  {Object.entries(Atlas.BIOMES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <OwnColours drawing={drawing} onChange={(colours) => tweak('colours', { ...drawing, colours })} />
              {city && (
                <label>
                  <span>
                    Buildings <Help topic="birdsEye" />
                  </span>
                  <select value={drawing.birdsEye ? 'bird' : 'above'} onChange={(e) => commit({ ...drawing, birdsEye: e.target.value === 'bird' })}>
                    <option value="above">From above (a town plan)</option>
                    <option value="bird">Bird’s-eye (buildings stand up)</option>
                  </select>
                </label>
              )}
              {top && !under && (
                <label>
                  Ground to start on
                  <select
                    value={drawing.groundBase ?? 'grass'}
                    onChange={async (e) => {
                      const groundBase = e.target.value as GroundId
                      // a pack's floor texture needs its pictures first
                      const kit = groundKits.find((k) => kitOf(groundBase)?.piece.id === k.id)
                      if (kit && !(await loadKit(kit, drawing))) return toast(`Couldn’t download ${kit.label}. Are you online?`)
                      commit({ ...drawing, groundBase })
                    }}
                  >
                    {groundsFor(city).map((g) => (
                      <option key={g} value={g}>
                        {GROUNDS[g]}
                      </option>
                    ))}
                    {!!groundKits.length && (
                      <optgroup label="Floor textures">
                        {groundKits.map((k) => (
                          <option key={k.id} value={`pack:${k.id}@${k.rev}`}>
                            {k.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
              )}
              {!battle && !under && (
                <label>
                  Start from
                  <select value={drawing.background === 'sea' ? 'sea' : 'land'} onChange={(e) => commit({ ...drawing, background: e.target.value === 'sea' ? 'sea' : 'parchment' })}>
                    <option value="sea">Open sea (paint the land)</option>
                    <option value="land">All land (carve out the water)</option>
                  </select>
                </label>
              )}
              <label className="check">
                <input type="checkbox" checked={drawing.shadows !== false} onChange={(e) => commit({ ...drawing, shadows: e.target.checked })} /> {top ? 'Shadows under pieces' : 'Shading under pieces'}
              </label>
              <label className="check">
                <input type="checkbox" checked={drawing.frame !== false} onChange={(e) => commit({ ...drawing, frame: e.target.checked })} /> Border around the map
              </label>
              {(!under || battle) && (
                <button type="button" onClick={() => commit({ ...drawing, seed: 1 + Math.floor(Math.random() * 99999) })}>
                  {battle ? 'Redraw the uneven edges' : "Redraw the coastline’s wiggles"}
                </button>
              )}
              {!city && (
                <label>
                  Grid
                  <select value={drawing.grid} onChange={(e) => commit({ ...drawing, grid: e.target.value as Drawing['grid'] })}>
                    <option value="none">None</option>
                    <option value="square">Squares</option>
                    <option value="hex">Hexes</option>
                  </select>
                </label>
              )}
              {!city && drawing.grid !== 'none' && (
                <label>
                  Grid size: {drawing.gridSize}px
                  <input
                    type="range"
                    min={20}
                    max={200}
                    step={5}
                    value={drawing.gridSize}
                    onChange={(e) => tweak('gridSize', { ...drawing, gridSize: Number(e.target.value) })}
                  />
                </label>
              )}
              <p className="muted small">
                {W} × {H} px{city ? `, about ${Math.round((W / drawing.gridSize) * 5)} × ${Math.round((H / drawing.gridSize) * 5)} ft` : ''}. Pins and regions are added on the map itself, after you press Done.
              </p>
            </div>
          </details>
        </aside>
      </div>
    </div>
  )
}

function ToolOptions(p: {
  tool: Tool
  tools: ToolDef[]
  drawing: Drawing
  W: number
  H: number
  lineStyle: LineStyle
  setLineStyle: (s: LineStyle) => void
  lineOpts: LineOpts
  setLineOpts: (o: LineOpts) => void
  labelText: string
  setLabelText: (s: string) => void
  labelSize: number
  setLabelSize: (n: number) => void
  brush: LandBrush
  setBrush: (b: LandBrush) => void
  piece: PieceChoice
  setPiece: (b: PieceChoice) => void
  recent: string[]
  spray: { spread: number; thickness: number }
  setSpray: (s: { spread: number; thickness: number }) => void
  labelFont: LabelFont
  setLabelFont: (f: LabelFont) => void
  groundBrush: GroundBrush
  setGroundBrush: (b: GroundBrush) => void
  roomBrush: RoomBrush
  setRoomBrush: (b: RoomBrush) => void
  setOutside: (o: 'rock' | 'ground') => void
  tileBrush: TileBrush
  setTileBrush: (b: TileBrush) => void
  groundKits: PackPiece[]
  onPiecePicked?: () => void
}) {
  const words = useWords()
  const battle = p.drawing.scene === 'battle'
  const city = p.drawing.scene === 'city'
  const top = fromAbove(p.drawing)
  const tint = tintOf(p.drawing)
  const grid = p.drawing.gridSize || 70
  const step = groundStep(p.drawing)
  const def = p.tools.find((t) => t.id === p.tool)
  const big = Math.max(p.W, p.H)
  // floors are for rooms; a town's ground is the open ground
  const grounds = groundsFor(city)
  const lines = battle ? BATTLE_LINES : city ? CITY_LINES : WORLD_LINES
  const way = wayOf(p.lineStyle, p.drawing)
  return (
    <div className="form">
      <h2>
        {def?.label}
        {p.tool === 'land' && <Help topic={top ? 'groundBrush' : 'landBrush'} />}
        {p.tool === 'coast' && <Help topic="coastBrush" />}
        {p.tool === 'room' && <Help topic="rooms" />}
        {p.tool === 'tiles' && <Help topic="tileWalls" />}
        {p.tool === 'line' && city && <Help topic="cityLines" />}
        {p.tool === 'stamp' && <Help topic="mapPieces" />}
        {p.tool === 'label' && <Help topic="curvedLabels" />}
      </h2>
      <p className="muted small">
        {forDevice(def?.hint ?? '')}. <span className="pan-tip">Key: {TOOL_KEYS[p.tool]}. Hold Space and drag to pan from any tool.</span>
        <span className="pan-tip-touch">Drag with two fingers to move the map, or pinch to zoom.</span>
      </p>
      {p.tool === 'land' && top && (
        <>
          <div className="swatch-grid">
            {grounds.map((g) => (
              <button key={g} className={p.groundBrush.ground === g ? 'on' : ''} aria-pressed={p.groundBrush.ground === g} onClick={() => p.setGroundBrush({ ...p.groundBrush, ground: g, inside: FLOORS.includes(g) })}>
                <span className="chip" style={{ width: 16, height: 16, background: groundColour(g, tint) }} /> {GROUNDS[g]}
              </button>
            ))}
          </div>
          <KitPicker
            kits={p.groundKits}
            drawing={p.drawing}
            label="Floor textures"
            value={p.groundBrush.ground}
            onPick={(ground) => p.setGroundBrush({ ...p.groundBrush, ground: ground as GroundId, inside: laidGround(ground) })}
          />
          <label>
            Brush size: {p.groundBrush.size}px ({Math.round((p.groundBrush.size / grid) * 5)} ft)
            <input type="range" min={Math.round(step / 4)} max={step * 8} value={p.groundBrush.size} onChange={(e) => p.setGroundBrush({ ...p.groundBrush, size: Number(e.target.value) })} />
          </label>
          {!!p.drawing.rooms?.length && (
            <label className="check">
              <input type="checkbox" checked={p.groundBrush.inside} onChange={(e) => p.setGroundBrush({ ...p.groundBrush, inside: e.target.checked })} /> Keep inside the rooms
            </label>
          )}
        </>
      )}
      {p.tool === 'land' && top && city && p.groundBrush.ground === 'water' && <p className="muted small">For the sea or a harbour with its shore drawn, use Coast; for a river, Line.</p>}
      {p.tool === 'tiles' && <WallOptions drawing={p.drawing} brush={p.tileBrush} setBrush={p.setTileBrush} />}
      {p.tool === 'room' && (
        <>
          <div className="swatch-grid">
            {ROOM_SHAPES.map((r) => (
              <button key={r.id} className={p.roomBrush.shape === r.id ? 'on' : ''} aria-pressed={p.roomBrush.shape === r.id} title={r.hint} onClick={() => p.setRoomBrush({ ...p.roomBrush, shape: r.id })}>
                <span aria-hidden>{r.icon}</span> {r.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button className={p.roomBrush.mode === 'dig' ? 'primary' : ''} onClick={() => p.setRoomBrush({ ...p.roomBrush, mode: 'dig' })}>
              Dig out
            </button>
            <button className={p.roomBrush.mode === 'fill' ? 'primary' : ''} onClick={() => p.setRoomBrush({ ...p.roomBrush, mode: 'fill' })}>
              Fill in
            </button>
          </div>
          {p.roomBrush.shape === 'corridor' && (
            <label>
              Passage width
              <select value={p.roomBrush.width} onChange={(e) => p.setRoomBrush({ ...p.roomBrush, width: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n * grid}>
                    {n * 5} ft
                  </option>
                ))}
              </select>
            </label>
          )}
          {p.roomBrush.shape === 'cave' && (
            <label>
              Brush size: {Math.round((p.roomBrush.cave / grid) * 5)} ft
              <input type="range" min={grid} max={grid * 8} step={grid / 2} value={p.roomBrush.cave} onChange={(e) => p.setRoomBrush({ ...p.roomBrush, cave: Number(e.target.value) })} />
            </label>
          )}
          {p.drawing.grid === 'square' && p.roomBrush.shape !== 'cave' && (
            <label className="check">
              <input type="checkbox" checked={p.roomBrush.snap} onChange={(e) => p.setRoomBrush({ ...p.roomBrush, snap: e.target.checked })} /> Snap to the squares
            </label>
          )}
          {p.roomBrush.mode === 'dig' && (
            <label className="check">
              <input type="checkbox" checked={p.roomBrush.secret} onChange={(e) => p.setRoomBrush({ ...p.roomBrush, secret: e.target.checked })} /> {words.building ? 'Private: a secret room readers don’t see' : 'GM only: a secret room players don’t see'} <Help topic="secretRooms" />
            </label>
          )}
          <label>
            <span>
              Outside the rooms <Help topic="roomOutside" />
            </span>
            <select value={p.drawing.outside ?? 'ground'} onChange={(e) => p.setOutside(e.target.value as 'rock' | 'ground')}>
              <option value="rock">Solid rock (a dungeon)</option>
              <option value="ground">The ground (buildings, ruins)</option>
            </select>
          </label>
          <p className="muted small">{forDevice('Doors are in the Place tool: click a wall or a passage and the door fits itself across it, on the grid line.')}</p>
        </>
      )}
      {(p.tool === 'coast' || (p.tool === 'land' && !top)) && (
        <>
          <div className="row" role="group" aria-label="Paint with">
            {[false, true].map((shape) => (
              <button key={String(shape)} type="button" className={!!p.brush.shape === shape ? 'primary' : ''} aria-pressed={!!p.brush.shape === shape} onClick={() => p.setBrush({ ...p.brush, shape })}>
                <Ico as={shape ? PolygonIcon : PaintBrushBroad} /> {shape ? 'Shape' : 'Brush'}
              </button>
            ))}
          </div>
          <div className="row" role="group" aria-label="Paint">
            <button aria-pressed={p.brush.mode === 'land'} className={p.brush.mode === 'land' ? 'primary' : ''} onClick={() => p.setBrush({ ...p.brush, mode: 'land' })}>
              Land
            </button>
            <button aria-pressed={p.brush.mode === 'water'} className={p.brush.mode === 'water' ? 'primary' : ''} onClick={() => p.setBrush({ ...p.brush, mode: 'water' })}>
              {city ? 'Sea' : 'Water'}
            </button>
          </div>
          {p.brush.shape ? (
            <p className="muted small">{forDevice(`Draw round the outline in one go and let go: all of it becomes ${p.brush.mode === 'land' ? 'land' : city ? 'sea' : 'water'}. Or click its corners one by one, then the first one again.`)}</p>
          ) : (
            <label>
              Brush size: {p.brush.size}px
              <input type="range" min={Math.round(big / 200)} max={Math.round(big / 4)} value={p.brush.size} onChange={(e) => p.setBrush({ ...p.brush, size: Number(e.target.value) })} />
            </label>
          )}
        </>
      )}
      {p.tool === 'line' && (
        <>
          <p className="muted small">
            {battle
              ? 'These lines are part of the picture. A stone wall or hedge stops light and tokens, as the walls of Rooms and Wall pieces do.'
              : 'These lines are part of the picture. For a road or border you can name, link, hide or date, use Line on the map itself.'}
          </p>
          <div className="swatch-grid">
            {lines.map((s) => (
              <button key={s} className={p.lineStyle === s ? 'on' : ''} aria-pressed={p.lineStyle === s} onClick={() => p.setLineStyle(s)}>
                {/* (on a scrap of paper, as on the map: ink on the dark panel couldn't be seen) */}
                <svg className="line-sample" width="34" height="12" aria-hidden>
                  <path d="M2 6 H32" stroke={LINE_STYLES[s].color} strokeWidth={Math.min(6, LINE_STYLES[s].width)} strokeDasharray={LINE_STYLES[s].dash ? '6 4' : undefined} />
                </svg>
                {top && s === 'wall' ? 'Stone wall' : LINE_STYLES[s].label}
              </button>
            ))}
          </div>
          {way && (
            <label>
              {way === 'street' ? 'Street' : 'River'} width
              <select value={p.lineOpts.ft[way]} onChange={(e) => p.setLineOpts({ ...p.lineOpts, ft: { ...p.lineOpts.ft, [way]: Number(e.target.value) } })}>
                {LINE_FT[way].map((ft) => (
                  <option key={ft} value={ft}>
                    {ft} ft{FT_NOTE[`${way} ${ft}`] ?? ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {p.lineStyle === 'townwall' && <TowerPicker drawing={p.drawing} value={p.lineOpts.towers} onPick={(towers) => p.setLineOpts({ ...p.lineOpts, towers })} />}
        </>
      )}
      {p.tool === 'stamp' && (
        <>
          <PiecePicker drawing={p.drawing} W={p.W} H={p.H} piece={p.piece} setPiece={p.setPiece} recent={p.recent} onPicked={p.onPiecePicked} />
          {city && WALL_PIECES.includes(p.piece.asset) && <p className="muted small">{forDevice('Click on a town wall and it fits itself into the wall, facing out of town.')}</p>}
          <h3>
            Scatter brush <Help topic="scatterBrush" />
          </h3>
          <label>
            Brush spread: {p.spray.spread}px
            <input type="range" min={Math.round(big / 100)} max={Math.round(big / 5)} value={p.spray.spread} onChange={(e) => p.setSpray({ ...p.spray, spread: Number(e.target.value) })} />
          </label>
          <label>
            How thick: {THICKNESS[p.spray.thickness].label}
            <input type="range" min={0} max={THICKNESS.length - 1} value={p.spray.thickness} onChange={(e) => p.setSpray({ ...p.spray, thickness: Number(e.target.value) })} />
          </label>
        </>
      )}
      {p.tool === 'label' && (
        <>
          <label>
            Text
            <input value={p.labelText} onChange={(e) => p.setLabelText(e.target.value)} placeholder={forDevice('Type, then click or drag on the map')} />
          </label>
          <label>
            Lettering
            <select value={p.labelFont} onChange={(e) => p.setLabelFont(e.target.value as LabelFont)}>
              {(Object.keys(FONTS) as LabelFont[]).map((f) => (
                <option key={f} value={f}>
                  {FONTS[f].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Size: {p.labelSize}px
            <input type="range" min={12} max={160} value={p.labelSize} onChange={(e) => p.setLabelSize(Number(e.target.value))} />
          </label>
        </>
      )}
    </div>
  )
}

/** The towers a town wall gets at its corners: one of the wall tower's versions, or none. */
/** The Walls tool's options: the wall or fence to build with, and what a click or drag does. */
function WallOptions({ drawing, brush, setBrush }: { drawing: Drawing; brush: TileBrush; setBrush: (b: TileBrush) => void }) {
  const { worldId, world } = useWorld()
  const kits = useKits('tiles')
  // Whether the Warded Atlas pack's list has ever reached this device (it's downloaded on first use).
  const builtinHere = useLiveQuery(async () => !!(await db.packs.get(BUILTIN_PACK)), [])
  // (Walls may be the first thing opened that needs it.)
  useEffect(() => void loadBuiltinPack(), [])
  const noAnswer = useSyncExternalStore(packFetch.subscribe, packFetch.failed)
  const modes: { id: TileBrush['mode']; label: string; hint: string }[] = [
    { id: 'build', label: 'Build', hint: 'Drag along the squares the wall runs through' },
    { id: 'door', label: 'Doorway', hint: 'Click a square of straight wall to leave a doorway in it (click it again to wall it up)' },
    { id: 'broken', label: 'Broken', hint: 'Click a square of straight wall to break it' },
    { id: 'remove', label: 'Take away', hint: 'Drag across wall to take it away' },
  ]
  const mode = modes.find((m) => m.id === brush.mode)!
  if (!kits.length) {
    if (builtinHere === undefined) return null
    // Not downloaded yet: say so, and that it needs the internet (switching anything on wouldn't help).
    if (!builtinHere)
      return noAnswer ? (
        <PackTrouble list instead="Meanwhile the Line tool draws stone walls and fences." />
      ) : (
        <p className="muted small">Wall pieces download the first time you use them and need the internet. They’re on their way. Meanwhile the Line tool draws stone walls and fences.</p>
      )
    // On this device but switched off for this world: that switch is in World settings.
    if (!worldPacks(world ?? undefined).includes(BUILTIN_PACK))
      return (
        <p className="muted small">
          Walls and fences come from map packs. Switch the Warded Atlas pack on for this world in <Link to={`${worldPath(worldId)}/settings?at=packs`}>World settings › Advanced › Map pieces</Link>.
        </p>
      )
    return <p className="muted small">No walls or fences in your map packs yet. The Line tool draws stone walls and fences.</p>
  }
  const set = brush.set && kitOf(brush.set) ? brush.set : undefined
  return (
    <>
      <div className="row wrap" role="group" aria-label="What the Wall pieces tool does">
        {modes.map((m) => (
          <button key={m.id} type="button" className={brush.mode === m.id ? 'primary' : ''} aria-pressed={brush.mode === m.id} onClick={() => setBrush({ ...brush, mode: m.id })}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="muted small">{forDevice(mode.hint)}.</p>
      <KitPicker kits={kits} drawing={drawing} label="Walls and fences" value={set} onPick={(name) => setBrush({ set: name, mode: 'build' })} />
    </>
  )
}

function TowerPicker({ drawing, value, onPick }: { drawing: Drawing; value: number; onPick: (v: number) => void }) {
  if (!Atlas.assets['ct-wall-tower']) return null
  return (
    <div className="label">
      <span>Towers at the corners: {value < 0 ? 'none' : `version ${value + 1}`}</span>
      <div className="version-grid" role="radiogroup" aria-label="Towers">
        <button type="button" role="radio" aria-checked={value < 0} className={value < 0 ? 'on' : ''} title="No towers" onClick={() => onPick(-1)}>
          <span className="version-any" aria-hidden>
            ∅
          </span>
          <span>None</span>
        </button>
        {Array.from({ length: 8 }, (_, i) => (
          <button key={i} type="button" role="radio" aria-checked={value === i} className={value === i ? 'on' : ''} title={`Version ${i + 1}`} onClick={() => onPick(i)}>
            <PieceThumb asset="ct-wall-tower" look={drawing.look} biome={drawing.biome} colours={drawing.colours} variant={i} px={40} />
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Turning a piece when it's placed: at random, as drawn, or a set angle. */
const TURNS: Turn[] = ['random', 0, 45, 90, 135, 180, 225, 270, 315]

/**
 * The library: search it, or browse it by group, with a little drawing of each piece in the map's
 * own look. With "Mix several pieces" on, clicking pieces adds them to the brush or takes them out.
 */
function PiecePicker({ drawing, W, H, piece, setPiece, recent, onPicked }: { drawing: Drawing; W: number; H: number; piece: PieceChoice; setPiece: (b: PieceChoice) => void; recent: string[]; /** A piece was picked and is ready to place (not while mixing, where more are to come). */ onPicked?: () => void }) {
  const def = Atlas.assets[piece.asset]
  const big = Math.max(W, H)
  const battle = drawing.scene === 'battle'
  const city = drawing.scene === 'city'
  const dungeon = (g: { categories: string[] }) => g.categories.some((c) => c.startsWith('dg-'))
  // underground, the dungeon pieces come first; towns have their own, then the battle-map pieces drawn small
  const groups = city ? CITY_GROUPS : !battle ? ASSET_GROUPS : drawing.outside === 'rock' ? [...BATTLE_GROUPS.filter(dungeon), ...BATTLE_GROUPS.filter((g) => !dungeon(g))] : BATTLE_GROUPS
  const [query, setQuery] = useState('')
  const [mixing, setMixing] = useState(piece.mix.length > 0)
  // the app's drawn pieces, or the GM's own map packs
  const [from, setFrom] = useState<'drawn' | 'packs'>(isPackAsset(piece.asset) ? 'packs' : 'drawn')
  const pool = [piece.asset, ...piece.mix]
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
  // A word is found from its start (“tree” is not in “street”), and a piece's own name comes before the
  // other words it answers to; only when nothing starts that way is it looked for inside words.
  const all = words.length ? groups.flatMap((g) => assetNamesIn(g.categories).map((n) => ({ n, name: Atlas.assets[n].label.toLowerCase(), also: `${n.replace(/^(bm|dg|ct|gm)-/, '').replace(/-/g, ' ')} ${KEYWORDS[n] ?? ''} ${g.label}`.toLowerCase() }))) : []
  const starts = (text: string, w: string) => text.split(/[^\p{L}\p{N}]+/u).some((x) => x.startsWith(w))
  const nameRank = ({ name }: { name: string }) => (words.every((w) => name === w || name === `${w}s`) ? 0 : words.every((w) => name.startsWith(w)) ? 1 : words.every((w) => starts(name, w)) ? 2 : 3)
  const whole = all.filter((x) => words.every((w) => starts(`${x.name} ${x.also}`, w)))
  const matches = (whole.length ? whole : all.filter((x) => words.every((w) => `${x.name} ${x.also}`.includes(w))))
    .map((x) => ({ n: x.n, rank: nameRank(x) }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.n)
  const pick = (n: string) => {
    if (!mixing) {
      setPiece({ ...choose(n, W, H, drawing), ...(piece.tint ? { tint: true } : {}), ...(piece.state ? { state: piece.state } : {}) })
      return onPicked?.()
    }
    if (n === piece.asset) {
      // taking out the main piece hands its place to the next one in the mix
      if (piece.mix.length) setPiece({ ...choose(piece.mix[0], W, H, drawing), turn: piece.turn, mix: piece.mix.slice(1) })
    } else setPiece({ ...piece, variant: 'random', mix: piece.mix.includes(n) ? piece.mix.filter((m) => m !== n) : [...piece.mix, n] })
  }
  const grid = (names: string[]) => (
    <div className="stamp-grid">
      {names.map((n) => (
        <button key={n} className={pool.includes(n) ? 'on' : ''} title={Atlas.assets[n].label} aria-pressed={pool.includes(n)} onClick={() => pick(n)}>
          <PieceThumb asset={n} look={drawing.look} biome={drawing.biome} colours={drawing.colours} />
          <span>{Atlas.assets[n].label}</span>
        </button>
      ))}
    </div>
  )
  const shown = recent.filter((n) => Atlas.assets[n] && groups.some((g) => g.categories.includes(Atlas.assets[n].category)))
  return (
    <>
      <div className="piece-from">
      <div className="segmented" role="tablist" aria-label="Which pieces">
        <button type="button" role="tab" aria-selected={from === 'drawn'} className={from === 'drawn' ? 'on' : ''} onClick={() => setFrom('drawn')}>
          Drawn by the app
        </button>
        <button type="button" role="tab" aria-selected={from === 'packs'} className={from === 'packs' ? 'on' : ''} onClick={() => setFrom('packs')}>
          Your packs
        </button>
      </div>
      <Help topic="packPicker" keep />
      </div>
      <input type="search" className="piece-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={from === 'packs' ? 'Find a piece in your packs' : battle ? 'Find a piece: tree, door, altar…' : city ? 'Find a piece: houses, castle, ship…' : 'Find a piece: mountain, ship, town…'} aria-label="Find a piece" />
      {from === 'packs' ? (
        <PackPicker drawing={drawing} words={words} pool={pool} state={piece.state} onPick={pick} />
      ) : words.length ? (
        matches.length ? (
          grid(matches)
        ) : (
          <p className="muted small">Nothing called that. Try another word, or clear the search to browse.</p>
        )
      ) : (
        <>
          {shown.length > 1 && (
            <div className="label">
              <span>Recently used</span>
              {grid(shown)}
            </div>
          )}
          {groups.filter((g) => assetNamesIn(g.categories).length).map((g) => (
            <details key={g.label} className="piece-group" open={g.categories.includes(def?.category ?? '') || undefined}>
              <summary>
                {g.label}
                {g.categories.includes('gm-marks') && <> <Help topic="gmMarks" /></>}
              </summary>
              {grid(assetNamesIn(g.categories))}
            </details>
          ))}
        </>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={mixing}
          onChange={(e) => {
            setMixing(e.target.checked)
            if (!e.target.checked && piece.mix.length) setPiece({ ...piece, mix: [] })
          }}
        />{' '}
        Mix several pieces <Help topic="pieceMix" />
      </label>
      {pool.some(isPackAsset) && (
        <label className="check">
          <input type="checkbox" checked={!!piece.tint} onChange={(e) => setPiece({ ...piece, tint: e.target.checked || undefined })} /> Tint your pieces to the map’s look <Help topic="packTint" />
        </label>
      )}
      {def && pool.length === 1 && <ConditionPicker asset={piece.asset} drawing={drawing} value={piece.state} onPick={(state) => setPiece({ ...piece, state })} />}
      {mixing && (
        <p className="muted small">
          {pool.length > 1 ? `Mixing ${pool.map((n) => Atlas.assets[n]?.label ?? n).join(', ')}.` : `${def?.label ?? 'This piece'} so far.`} {forDevice('Click pieces above to add them or take them out; each click or scatter picks one at random.')}
        </p>
      )}
      <label>
        Size: {piece.size}px{pool.length > 1 ? ' (the others scale with it)' : ''}
        <input type="range" min={Math.max(4, Math.round(big / 300))} max={Math.round(big / 3)} value={piece.size} onChange={(e) => setPiece({ ...piece, size: Number(e.target.value) })} />
      </label>
      {pool.some(canTurn) && (
        <label>
          <span>
            Turn <Help topic="pieceTurn" />
          </span>
          <select value={String(piece.turn)} onChange={(e) => setPiece({ ...piece, turn: e.target.value === 'random' || e.target.value === 'street' ? e.target.value : Number(e.target.value) })}>
            {(drawing.scene === 'city' ? (['street', ...TURNS] as Turn[]) : TURNS).map((t) => (
              <option key={t} value={String(t)}>
                {t === 'street' ? 'Square to the nearest street' : t === 'random' ? 'Each one at random' : t === 0 ? 'As drawn' : `${t}°`}
              </option>
            ))}
          </select>
        </label>
      )}
      {def && pool.length === 1 && (
        <div className="label">
          <span>Version: {piece.variant === 'random' ? 'a different one each time' : piece.variant + 1}</span>
          <VersionPicker asset={piece.asset} drawing={drawing} value={piece.variant} any onPick={(v) => setPiece({ ...piece, variant: v })} />
        </div>
      )}
    </>
  )
}

/** The 8 versions of a piece, drawn small so you can see each before choosing; "Any" mixes them. */
function VersionPicker({ asset, drawing, value, any, onPick }: { asset: string; drawing: Drawing; value?: number | 'random'; any?: boolean; onPick: (v: number | 'random') => void }) {
  const recipe = Atlas.assets[asset]?.kind === 'recipe'
  // the GM's own pack pieces have as many versions as pictures (up to 8)
  const count = Atlas.assets[asset]?.versions ?? 8
  return (
    <div className="version-grid" role="radiogroup" aria-label="Version">
      {any && (
        <button type="button" role="radio" aria-checked={value === 'random'} className={value === 'random' ? 'on' : ''} title="A different one each time" onClick={() => onPick('random')}>
          <span className="version-any" aria-hidden>
            <Ico as={DiceFive} />
          </span>
          <span>Any</span>
        </button>
      )}
      {Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} className={value === i ? 'on' : ''} title={`Version ${i + 1}`} onClick={() => onPick(i)}>
          <PieceThumb asset={asset} look={drawing.look} biome={drawing.biome} colours={drawing.colours} variant={i} seed={recipe ? versionSeed(i) : 7} px={40} />
          <span>{i + 1}</span>
        </button>
      ))}
    </div>
  )
}

function PieceThumb({ asset, look, biome, colours, variant = 0, seed = 7, px = 48 }: { asset: string; look?: Look; biome?: Biome; colours?: Drawing['colours']; variant?: number; seed?: number; px?: number }) {
  const own = JSON.stringify(colours ?? '')
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    c.width = px * dpr
    c.height = px * dpr
    const ctx = c.getContext('2d')!
    ctx.scale((dpr * px) / 48, (dpr * px) / 48)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const st = styleFor({ background: 'sea', grid: 'none', gridSize: 70, shapes: [], look, biome, colours }, 1400, 1400)
    if (st.mode === 'colour') st.paper = st.tint.land
    ctx.fillStyle = st.paper
    ctx.fillRect(0, 0, 48, 48)
    const def = Atlas.assets[asset]
    const side = def?.view === 'side'
    const wide = asset === 'cartouche' || asset === 'scale-bar' || def?.category === 'settlements' || def?.category === 'landmarks'
    drawPiece(ctx, { id: asset, asset, at: [24, side ? 42 : 24], size: side ? (wide ? 26 : 34) : 40, seed, variant, flip: false }, st)
  }, [asset, look, biome, own, variant, seed, px]) // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} style={{ width: px, height: px, borderRadius: 4 }} aria-hidden />
}

function ShapeProps({ shape, bends, drawing, pin, onLink, onChange, onReveal, onDelete, onClose }: {
  shape: Shape
  drawing: Drawing
  /** The pin a linked piece works as, if it's linked to a page. */
  pin?: Pin
  onLink: (entity: Entity) => void
  onChange: (p: Partial<Shape>) => void
  /** A secret door the players have found becomes a plain door. */
  onReveal?: () => void
  onDelete: () => void
  onClose: () => void
  /** Whether the line in hand shows its dots (not with another tool picked, or on a locked layer). */
  bends: boolean
}) {
  const words = useWords()
  const title =
    shape.kind === 'area' ? 'Area' : shape.kind === 'line' ? 'Line' : shape.kind === 'stamp' ? STAMPS[shape.stamp] : shape.kind === 'asset' ? (Atlas.assets[shape.asset]?.label ?? 'Piece') : 'Label'
  const way = shape.kind === 'line' ? wayOf(shape.style, drawing) : undefined
  const wayFt = shape.kind === 'line' && way ? Math.round(((way === 'street' ? streetWidth : riverWidth)(shape, drawing) / (drawing.gridSize || 70)) * 5) : 0
  // who sees it: on its own copy of the map for the GM, or for everyone
  const secret = (shape.kind === 'asset' || shape.kind === 'line' || shape.kind === 'label') && (
    <section className="gm-only">
      {shape.kind === 'asset' && shape.asset === 'gm-secret-door' ? (
        <>
          <p className="muted small">{words.building ? 'Readers see plain wall here.' : 'Players see plain wall here until they find it.'}</p>
          {onReveal && (
            <button type="button" onClick={onReveal}>
              {words.building ? 'Make it an ordinary door' : 'Players found it: make it a door'}
            </button>
          )}
        </>
      ) : shape.kind === 'asset' && shape.asset.startsWith('gm-') ? (
        <label className="check">
          <input type="checkbox" checked={shape.gm !== false} onChange={(e) => onChange({ gm: e.target.checked ? undefined : false })} /> {words.building ? 'Private: readers don’t see it' : 'GM only: players don’t see it'}
        </label>
      ) : (
        <label className="check">
          <input type="checkbox" checked={!!shape.gm} onChange={(e) => onChange({ gm: e.target.checked || undefined })} /> {words.building ? 'Private: readers don’t see it' : 'GM only: players don’t see it'} <Help topic="gmOnly" />
        </label>
      )}
    </section>
  )
  return (
    <div className="form">
      <header>
        <h2>{title}</h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {shape.kind === 'area' && (
        <>
          <label>
            Terrain
            <select value={shape.terrain} onChange={(e) => onChange({ terrain: e.target.value as Terrain })}>
              {Object.entries(TERRAINS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={shape.smooth} onChange={(e) => onChange({ smooth: e.target.checked })} /> Smooth edges
          </label>
        </>
      )}
      {shape.kind === 'line' && (
        <>
          {bends && <p className="muted small">
            {onTouch() ? 'Drag a dot to bend it, or tap a dot and use the arrows at the top. A small dot adds a bend.' : 'Drag a dot to bend it, or use the arrow keys on it. A small dot adds a bend.'} Zoom in for more dots. <Help topic="bendLines" />
          </p>}
          <label>
            Style
            <select value={shape.style} onChange={(e) => onChange({ style: e.target.value as LineStyle, smooth: !STRAIGHT.includes(e.target.value as LineStyle) })}>
              {[...new Set([...(drawing.scene === 'battle' ? BATTLE_LINES : drawing.scene === 'city' ? CITY_LINES : WORLD_LINES), shape.style])].map((k) => (
                <option key={k} value={k}>
                  {LINE_STYLES[k].label}
                </option>
              ))}
            </select>
          </label>
          {way && (
            <label>
              {way === 'street' ? 'Street' : 'River'} width
              <select value={wayFt} onChange={(e) => onChange({ width: Math.round((Number(e.target.value) / 5) * (drawing.gridSize || 70)) })}>
                {[...new Set([...LINE_FT[way], wayFt])].sort((a, b) => a - b).map((ft) => (
                  <option key={ft} value={ft}>
                    {ft} ft
                  </option>
                ))}
              </select>
            </label>
          )}
          {shape.style === 'townwall' && <TowerPicker drawing={drawing} value={shape.towers ?? 0} onPick={(towers) => onChange({ towers })} />}
          {secret}
        </>
      )}
      {shape.kind === 'stamp' && (
        <>
          <label>
            Symbol
            <select value={shape.stamp} onChange={(e) => onChange({ stamp: e.target.value as StampKind })}>
              {Object.entries(STAMPS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Size: {shape.size}px
            <input type="range" min={20} max={300} value={shape.size} onChange={(e) => onChange({ size: Number(e.target.value) })} />
          </label>
        </>
      )}
      {shape.kind === 'asset' && (
        <>
          <label>
            Size: {shape.size}px
            <input type="range" min={4} max={Math.max(400, shape.size)} value={shape.size} onChange={(e) => onChange({ size: Number(e.target.value) })} />
          </label>
          <ConditionPicker asset={shape.asset} drawing={drawing} value={shape.state} onPick={(state) => onChange({ state })} />
          <div className="label">
            <span>Version</span>
            <VersionPicker
              asset={shape.asset}
              drawing={drawing}
              value={Atlas.assets[shape.asset]?.kind === 'recipe' ? Array.from({ length: 8 }, (_, i) => i).find((i) => versionSeed(i) === shape.seed) : shape.variant}
              onPick={(v) => v !== 'random' && onChange(Atlas.assets[shape.asset]?.kind === 'recipe' ? { variant: v, seed: versionSeed(v) } : { variant: v })}
            />
          </div>
          {Atlas.assets[shape.asset]?.kind === 'recipe' && (
            <button type="button" onClick={() => onChange({ seed: randomSeed() })}>
              Draw it differently
            </button>
          )}
          <label className="check">
            <input type="checkbox" checked={!!shape.flip} onChange={(e) => onChange({ flip: e.target.checked })} /> Mirror it
          </label>
          {canTurn(shape.asset) && (
            <label>
              <span>
                Turn: {shape.turn ?? 0}° <Help topic="pieceTurn" />
              </span>
              <div className="row">
                <input type="range" min={0} max={355} step={5} value={shape.turn ?? 0} onChange={(e) => onChange({ turn: Number(e.target.value) })} />
                <button type="button" title="Turn a quarter clockwise" onClick={() => onChange({ turn: ((shape.turn ?? 0) + 90) % 360 })}>
                  ↻ 90°
                </button>
              </div>
            </label>
          )}
          {secret}
          <PieceLink shape={shape} pin={pin} onLink={onLink} />
        </>
      )}
      {shape.kind === 'label' && (
        <>
          <label>
            Text
            <input value={shape.text} onChange={(e) => onChange({ text: e.target.value })} />
          </label>
          <label>
            Size: {shape.size}px
            <input type="range" min={12} max={160} value={shape.size} onChange={(e) => onChange({ size: Number(e.target.value) })} />
          </label>
          <label>
            Lettering
            <select value={shape.font ?? 'place'} onChange={(e) => onChange({ font: e.target.value as LabelFont })}>
              {(Object.keys(FONTS) as LabelFont[]).map((f) => (
                <option key={f} value={f}>
                  {FONTS[f].label}
                </option>
              ))}
            </select>
          </label>
          <LabelInk value={shape.ink} onChange={(ink) => onChange({ ink })} />
          {shape.curve && (
            <button type="button" onClick={() => onChange({ curve: undefined })}>
              Straighten it
            </button>
          )}
          {secret}
        </>
      )}
      <p className="muted small">
        Drag it on the map to move it. {onTouch() ? 'Press Delete below to remove it' : `Press Delete to remove it${shape.kind === 'asset' && canTurn(shape.asset) ? ', or R to turn it (Shift+R turns it back)' : ''}`}.
      </p>
      <button className="danger" onClick={onDelete}>
        Delete
      </button>
    </div>
  )
}

/** A room, passage or cave, or a brush stroke of ground or land, picked with Select: change what it is, or delete it. */
function StrokeProps({ stroke, drawing, onChange, onDelete, onClose }: {
  stroke: Stroke
  drawing: Drawing
  onChange: (p: Partial<Stroke>) => void
  onDelete: () => void
  onClose: () => void
}) {
  const words = useWords()
  const city = drawing.scene === 'city'
  const room = 'shape' in stroke ? stroke : undefined
  const ground = 'ground' in stroke ? stroke : undefined
  const land = !room && !ground ? (stroke as LandStroke) : undefined
  const title = room ? (ROOM_SHAPES.find((r) => r.id === room.shape)?.label ?? 'Room') : ground ? `${groundName(ground.ground)} (painted)` : `${land?.mode === 'water' ? (city ? 'Sea' : 'Water') : 'Land'} (${land?.fill ? 'a shape' : 'painted'})`
  return (
    <div className="form">
      <header>
        <h2>{title}</h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {room && (
        <>
          <div className="row">
            <button className={room.mode === 'dig' ? 'primary' : ''} onClick={() => onChange({ mode: 'dig' })}>
              Dig out
            </button>
            <button className={room.mode === 'fill' ? 'primary' : ''} onClick={() => onChange({ mode: 'fill', gm: undefined, found: undefined })}>
              Fill in
            </button>
          </div>
          {room.mode === 'dig' && (
            <label className="check">
              <input type="checkbox" checked={!!room.gm} onChange={(e) => onChange(e.target.checked ? { gm: true } : { gm: undefined, found: room.found ?? room.id })} /> {words.building ? 'Private: a secret room readers don’t see' : 'GM only: a secret room players don’t see'} <Help topic="secretRooms" />
            </label>
          )}
          {room.mode === 'dig' && !room.gm && (
            <label className="check">
              <input type="checkbox" checked={!!room.found} onChange={(e) => onChange({ found: e.target.checked ? room.id : undefined })} /> Its own wall, even where it touches another room
            </label>
          )}
        </>
      )}
      {ground && (
        <label>
          Ground
          <select value={ground.ground} onChange={(e) => onChange({ ground: e.target.value as GroundId })}>
            {[...groundsFor(city), ...(isPackGround(ground.ground) ? [ground.ground] : [])].map((g) => (
              <option key={g} value={g}>
                {groundName(g)}
              </option>
            ))}
          </select>
        </label>
      )}
      {land && (
        <div className="row">
          <button className={land.mode === 'land' ? 'primary' : ''} onClick={() => onChange({ mode: 'land' })}>
            Land
          </button>
          <button className={land.mode === 'water' ? 'primary' : ''} onClick={() => onChange({ mode: 'water' })}>
            {city ? 'Sea' : 'Water'}
          </button>
        </div>
      )}
      <p className="muted small">
        {room ? `Drag its edge to move it.${room.shape === 'rect' || room.shape === 'round' ? forDevice(' Click inside a room to pick what stands in it.') : ''}` : land?.fill ? 'Drag its edge to move it.' : 'Drag along it to move it.'} {onTouch() ? 'Press Delete below to remove it.' : 'Press Delete to remove it.'}
      </p>
      <button className="danger" onClick={onDelete}>
        Delete
      </button>
    </div>
  )
}

/**
 * Link a piece to a page and it works like a pin on the map: click the cottage, read about the
 * cottage. The link is a real pin, so who can see it follows the same rules as any other pin.
 */
function PieceLink({ shape, pin, onLink }: { shape: Extract<Shape, { kind: 'asset' }>; pin?: Pin; onLink: (entity: Entity) => void }) {
  const { worldId } = useWorld()
  const words = useWords()
  const entities = useVisibleEntities(worldId)
  const linked = pin?.entityId ? entities.find((e) => e.id === pin.entityId) : undefined
  return (
    <section className="piece-link">
      <h3>
        Link to a page <Help topic="linkedPieces" />
      </h3>
      {pin ? (
        <>
          <div className="pin-link">
            <span className="small">Linked page</span>
            <PagePicker
              entities={entities}
              value={pin.entityId ?? ''}
              label="Linked page"
              placeholder="Find a page, or type a new name"
              onPick={(id, made?: Entity) => {
                const picked = made ?? entities.find((x) => x.id === id)
                // (never a GM-only page's name on a pin players can read: "Name on the map" below is theirs to set)
                const safe = !!picked && (picked.visibility === 'players' || (pin.visibility === 'gm' && !pin.revealedTo?.length))
                void db.pins.update(pin.id, { entityId: id || undefined, label: picked && safe ? picked.name : pin.label })
              }}
            />
          </div>
          <label>
            Name on the map
            <DraftText value={pin.label} onCommit={(label) => db.pins.update(pin.id, { label })} />
          </label>
          <div className="row spread">
            {gmOnly(shape) ? (
              <span className="muted small">{words.building ? 'Private' : 'GM only'}, like the piece</span>
            ) : (
              <VisibilityControl
                compact
                fact
                value={pin.visibility}
                onChange={(v) => db.pins.update(pin.id, { visibility: v })}
                name={`“${pin.label || linked?.name || 'this place'}” on the map`}
                see={[
                  `Its name on the map${pin.label ? `, “${pin.label}”` : ''}, and that they can open it`,
                  linked ? (linked.visibility === 'players' ? `The page “${linked.name}” when they open it` : `Not the page “${linked.name}”: that’s still ${words.building ? 'private' : 'GM only'}`) : 'No page: none is linked yet',
                ]}
              />
            )}
            <button
              type="button"
              onClick={async () => {
                const was = pin
                await db.pins.delete(pin.id)
                toast(`Unlinked “${was.label || linked?.name || 'the piece'}”.`, () => db.pins.put(was))
              }}
            >
              Unlink
            </button>
          </div>
          <p className="muted small">
            {pin.visibility === 'gm'
              ? 'Only you can open it for now.'
              : linked?.visibility === 'gm'
                ? `${words.building ? 'Readers' : 'Players'} can open it, but they won’t see the page until you ${words.building ? 'make that public' : 'reveal that'} too. They do see the name on the map${pin.label ? `, “${pin.label}”` : ''}, so change it if that gives too much away.`
                : `${words.building ? 'Readers' : 'Players'} can open it to read the page.`}{' '}
            A note and
            “opens map” are on the map itself, after you press Done.
          </p>
        </>
      ) : (
        <div className="pin-link">
          <span className="small">Linked page</span>
          <PagePicker
            entities={entities}
            label="Linked page"
            placeholder="Find a page, or type a new name"
            onPick={(id, made?: Entity) => {
              // (a page just made in the picker isn't in the list yet: it comes as `made`)
              const entity = made ?? entities.find((x) => x.id === id)
              if (entity) onLink(entity)
            }}
          />
        </div>
      )}
    </section>
  )
}

/** A shape of land or water being drawn: what will be filled, its outline, and the corners put down so far (the first one closes it). */
function OutlinePreview({ points, corners, mode, upp }: { points: Point[]; corners: Point[]; mode: 'land' | 'water'; upp: number }) {
  const line = pathFor(points, points.length > 2, false)
  return (
    <g pointerEvents="none">
      {line && <path d={line} fill={mode === 'water' ? 'rgba(80,140,190,.45)' : 'color-mix(in srgb, var(--gm-mark) 45%, transparent)'} stroke="var(--pin-edge)" strokeWidth={2 * upp} strokeDasharray={`${6 * upp} ${4 * upp}`} strokeLinejoin="round" />}
      {corners.map(([x, y], i) => (
        <circle key={i} className={`shape-corner${i ? '' : ' first'}`} cx={x} cy={y} r={(i ? 4 : 7) * upp} strokeWidth={2 * upp} />
      ))}
    </g>
  )
}

/** The outline of a room while it's being dragged out: gold to dig; red and crossed out to fill in, so colour isn't all that tells them apart. */
function RoomPreview({ room, upp }: { room: RoomStroke; upp: number }) {
  const colour = room.mode === 'dig' ? 'var(--gm-mark)' : 'var(--cut-mark)'
  const fill = room.mode === 'dig' ? 'color-mix(in srgb, var(--gm-mark) 25%, transparent)' : 'color-mix(in srgb, var(--cut-mark) 25%, transparent)'
  const dash = `${6 * upp} ${4 * upp}`
  const [[ax, ay], [bx, by]] = [room.points[0], room.points[room.points.length - 1]]
  const line = { fill: 'none', stroke: colour, strokeWidth: 2 * upp, pointerEvents: 'none' as const }
  const crossed = room.mode !== 'dig'
  const cross = (k: number) => {
    const [mx, my, dx, dy] = [(ax + bx) / 2, (ay + by) / 2, (Math.abs(bx - ax) / 2) * k, (Math.abs(by - ay) / 2) * k]
    return crossed && <path className="room-cross" d={`M${mx - dx} ${my - dy} L${mx + dx} ${my + dy} M${mx - dx} ${my + dy} L${mx + dx} ${my - dy}`} {...line} />
  }
  if (room.shape === 'rect')
    return <g><rect x={Math.min(ax, bx)} y={Math.min(ay, by)} width={Math.abs(bx - ax)} height={Math.abs(by - ay)} fill={fill} stroke={colour} strokeWidth={2 * upp} strokeDasharray={dash} pointerEvents="none" />{cross(1)}</g>
  if (room.shape === 'round')
    return <g><ellipse cx={(ax + bx) / 2} cy={(ay + by) / 2} rx={Math.abs(bx - ax) / 2} ry={Math.abs(by - ay) / 2} fill={fill} stroke={colour} strokeWidth={2 * upp} strokeDasharray={dash} pointerEvents="none" />{cross(Math.SQRT1_2)}</g>
  const d = room.points.length > 1 ? `M${room.points.map(([x, y]) => `${x} ${y}`).join(' L')}` : `M${ax} ${ay} l0.01 0`
  return (
    <>
    <path
      d={d}
      fill="none"
      stroke={colour}
      strokeOpacity={0.45}
      strokeWidth={room.size}
      strokeLinecap={room.shape === 'corridor' ? 'square' : 'round'}
      strokeLinejoin={room.shape === 'corridor' ? 'miter' : 'round'}
      pointerEvents="none"
    />
    {crossed && <path className="room-cross" d={d} {...line} strokeDasharray={dash} />}
    </>
  )
}
