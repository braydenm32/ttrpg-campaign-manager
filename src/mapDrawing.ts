/**
 * In-app map drawings. A drawing is brush strokes plus a list of shapes; it is painted in the
 * hand-inked style (src/mapArt/classic.ts) and the picture is stored as the map's image asset, so
 * drawn maps get pins, regions, player view and nested maps exactly like uploaded ones.
 */

export const TERRAINS = {
  land: { label: 'Land', fill: '#cdbb8b', edge: '#8a7650' },
  grass: { label: 'Grassland', fill: '#a9b56e', edge: '#6f7a3f' },
  forest: { label: 'Forest', fill: 'url(#p-forest)', edge: '#3f6131' },
  mountains: { label: 'Mountains', fill: 'url(#p-mountains)', edge: '#6b604d' },
  hills: { label: 'Hills', fill: 'url(#p-hills)', edge: '#8a7650' },
  swamp: { label: 'Swamp', fill: 'url(#p-swamp)', edge: '#4f5a33' },
  desert: { label: 'Desert', fill: 'url(#p-desert)', edge: '#b0904f' },
  snow: { label: 'Snow / ice', fill: '#e9eef2', edge: '#a6b4bf' },
  water: { label: 'Water', fill: 'url(#p-water)', edge: '#1f4a5c' },
  floor: { label: 'Stone floor', fill: 'url(#p-floor)', edge: '#1a1a1f' },
  wood: { label: 'Wood floor', fill: 'url(#p-wood)', edge: '#3d2a17' },
} as const
export type Terrain = keyof typeof TERRAINS

export const LINE_STYLES = {
  road: { label: 'Road', color: '#7a5a33', width: 5, dash: '14 10' },
  path: { label: 'Trail', color: '#7a5a33', width: 3, dash: '4 8' },
  river: { label: 'River', color: '#3f7f9e', width: 8, dash: '' },
  wall: { label: 'Wall', color: '#1a1a1f', width: 10, dash: '' },
  border: { label: 'Border', color: '#8b2f3c', width: 4, dash: '18 6 4 6' },
  ink: { label: 'Ink', color: '#3a2e1c', width: 3, dash: '' },
  fence: { label: 'Fence', color: '#6b4a2a', width: 4, dash: '3 7' },
  hedge: { label: 'Hedge', color: '#4f6a35', width: 16, dash: '' },
  cliff: { label: 'Cliff edge', color: '#5a5348', width: 7, dash: '' },
  dwall: { label: 'Inner wall', color: '#1a1a1f', width: 8, dash: '' },
  street: { label: 'Street', color: '#b59a6a', width: 12, dash: '' },
  townwall: { label: 'Town wall', color: '#6d6a64', width: 12, dash: '' },
} as const
export type LineStyle = keyof typeof LINE_STYLES

export const STAMPS = {
  city: 'City',
  town: 'Town',
  village: 'Village',
  castle: 'Castle',
  tower: 'Tower',
  ruins: 'Ruins',
  temple: 'Temple',
  inn: 'Inn',
  cave: 'Cave',
  dungeon: 'Dungeon',
  camp: 'Camp',
  ship: 'Ship',
  tree: 'Tree',
  peak: 'Mountain',
  door: 'Door',
  chest: 'Chest',
  stairs: 'Stairs',
  skull: 'Danger',
  star: 'Point of interest',
  compass: 'Compass',
} as const
export type StampKind = keyof typeof STAMPS

export type Point = [number, number]

/** Lettering for classic maps: a title, spaced capitals for regions, or italic place names. */
export type LabelFont = 'title' | 'region' | 'place'

export type Shape =
  | { id: string; kind: 'area'; terrain: Terrain; points: Point[]; smooth: boolean }
  | {
      id: string
      kind: 'line'
      style: LineStyle
      points: Point[]
      smooth: boolean
      /** Streets: how wide, in map pixels. */
      width?: number
      /** Town walls: which version of tower stands at the corners, or -1 for none. */
      towers?: number
      gm?: boolean
    }
  | { id: string; kind: 'stamp'; stamp: StampKind; at: Point; size: number }
  | {
      id: string
      kind: 'label'
      text: string
      at: Point
      size: number
      color: string
      italic: boolean
      /** Classic maps: the text follows this curve instead of sitting straight at `at`. */
      curve?: Point[]
      font?: LabelFont
      /** The GM's own colour for this label (#rrggbb); none = the map's ink. */
      ink?: string
      gm?: boolean
    }
  /** Classic maps: a piece from the hand-inked library (src/mapArt). `seed` makes each copy its own. */
  | { id: string; kind: 'asset'; asset: string; at: Point; size: number; seed: number; variant: number; flip?: boolean; turn?: number; gm?: boolean; tint?: boolean; state?: string }

/**
 * The colours of the coloured look that the GM may set for one map, over the climate's own. Each is
 * #rrggbb; anything else is ignored (see mapColours), because a drawing can come from someone else.
 */
export const MAP_COLOURS = [
  { key: 'grass', label: 'Grass' },
  { key: 'forest', label: 'Trees and hedges' },
  { key: 'water', label: 'Water' },
  { key: 'land', label: 'Earth and timber' },
  { key: 'sand', label: 'Sand, thatch and plaster' },
  { key: 'rock', label: 'Stone' },
  { key: 'roof', label: 'Roof tiles' },
  { key: 'snow', label: 'Snow and canvas' },
] as const
export type MapColour = (typeof MAP_COLOURS)[number]['key']
const HEX = /^#[0-9a-f]{6}$/i
/** A colour the app can use as it stands: #rrggbb, lower case. */
export const hexColour = (v: unknown) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : undefined)
/** The map's own colours that are usable, and no others. */
export function mapColours(d: Pick<Drawing, 'colours'> | undefined): Partial<Record<MapColour, string>> {
  const out: Partial<Record<MapColour, string>> = {}
  const own: unknown = d?.colours
  if (!own || typeof own !== 'object') return out
  for (const { key } of MAP_COLOURS) {
    const v = hexColour((own as Record<string, unknown>)[key])
    if (v) out[key] = v
  }
  return out
}

export const BACKGROUNDS = {
  sea: { label: 'Open sea (draw land on it)', fill: 'url(#p-sea)' },
  parchment: { label: 'Parchment', fill: '#e8dcb8' },
  grass: { label: 'Grassland', fill: '#a9b56e' },
  stone: { label: 'Dark stone (dungeons)', fill: '#24222a' },
} as const
export type Background = keyof typeof BACKGROUNDS

/**
 * 'classic' is the hand-inked fantasy map look. 'simple' was the original flat look; it is no longer
 * offered, and old simple drawings are turned into classic ones (see toClassic).
 */
export type MapStyle = 'simple' | 'classic'
export type Look = 'parchment' | 'white' | 'colour'
export type Biome = 'temperate' | 'autumn' | 'winter' | 'desert' | 'swamp' | 'tropical'
export type LayerId = 'land' | 'rivers' | 'paths' | 'objects' | 'labels'
/**
 * A world or region seen from the side (mountains, forests); a town or city seen from above, as a
 * town plan; or a battle map, dungeon or building seen from above on 5 ft squares.
 */
export type Scene = 'world' | 'city' | 'battle'

/** On town maps a 5 ft square is this many pixels (about 1.4 px to a foot), so a house is a few dozen pixels. */
export const CITY_GRID = 7

/**
 * Marks only the GM sees: anything ticked "GM only", and the GM marks (secret doors, traps, hidden
 * treasure, ambushes), which are GM only unless the GM shows them to the players.
 */
export const gmOnly = (s: Shape | RoomStroke) => {
  if (!('kind' in s)) return !!s.gm
  if (s.kind === 'asset') return s.asset.startsWith('gm-') ? s.gm !== false : !!s.gm
  return (s.kind === 'line' || s.kind === 'label') && !!s.gm
}

/** Whether a drawing has anything players mustn't see, so they need a picture of their own. */
export const hasSecrets = (d: Drawing) => d.shapes.some(gmOnly) || !!d.rooms?.some(gmOnly)

/** The drawing as players get it: without anything only the GM sees. */
export const forPlayers = (d: Drawing): Drawing => (hasSecrets(d) ? { ...d, shapes: d.shapes.filter((s) => !gmOnly(s)), rooms: d.rooms?.filter((r) => !gmOnly(r)) } : d)

/** Maps seen from above: whether the map is a town plan, battle map or dungeon rather than a side-on world map. */
export const fromAbove = (d: Pick<Drawing, 'scene'>) => d.scene === 'battle' || d.scene === 'city'

/**
 * How big the ground's texture and the small line work (fences, hedges, stone walls) are drawn, over
 * their battle-map size. On battle maps that's the grid; town maps keep them at a size that still
 * reads as grass or a hedge, rather than shrinking them to their true size in feet.
 */
export const drawUnit = (d: Pick<Drawing, 'scene' | 'gridSize'>) => (d.scene === 'city' ? 0.4 : (d.gridSize || 70) / 70)

/** What the ground of a battle map is painted with. */
export const GROUNDS = {
  grass: 'Grass',
  dirt: 'Dirt',
  sand: 'Sand',
  stone: 'Rocky ground',
  mud: 'Mud',
  snow: 'Snow',
  paving: 'Paving stones',
  floor: 'Smooth floor',
  boards: 'Wooden boards',
  water: 'Water',
} as const
/**
 * A ground: one the app paints (GROUNDS), or a floor texture from a map pack, named like a pack
 * piece (`pack:texture-cobblestone@1`, see src/packs/art.ts).
 */
export type GroundId = keyof typeof GROUNDS | `pack:${string}`
export const isPackGround = (g: GroundId): g is `pack:${string}` => g.startsWith('pack:')

/** A soft-edged brush stroke of one kind of ground on a battle map; later strokes paint over earlier ones. */
export interface GroundStroke {
  id: string
  ground: GroundId
  size: number
  points: Point[]
  /** Only paints inside the rooms (a floor that stops at the walls). */
  inside?: boolean
}

/**
 * A room on a battle map: floor dug out of the rock (or filled back in), in the order drawn. Rooms
 * that overlap or touch merge, and the walls run round the outside of them all.
 * rect and round: two opposite corners (round is the oval inside them). corridor: the middle of a
 * passage `size` wide. cave: a rough-edged brush stroke `size` wide.
 */
export interface RoomStroke {
  id: string
  mode: 'dig' | 'fill'
  shape: 'rect' | 'round' | 'corridor' | 'cave'
  points: Point[]
  size?: number
  /** A secret room or passage: only the GM sees it until the players find it. */
  gm?: boolean
  /**
   * It was a secret room and the players found it (its secret door's id; rooms found together share it):
   * it keeps its wall where it touches another room, instead of joining up with it (src/mapArt/rooms.ts).
   */
  found?: string
}

/** A brush stroke that paints land, or carves water (sea, lakes) back out of it. */
export interface LandStroke {
  id: string
  mode: 'land' | 'water'
  size: number
  points: Point[]
  /** A shape, not a brush stroke: `points` is its outline and the whole of it is land (or water). */
  fill?: boolean
}

export interface Drawing {
  background: Background
  grid: 'none' | 'square' | 'hex'
  gridSize: number
  shapes: Shape[]
  style?: MapStyle
  look?: Look
  biome?: Biome
  /** The GM's own colours for the coloured look, over the climate's (see MAP_COLOURS). */
  colours?: Partial<Record<MapColour, string>>
  shadows?: boolean
  /** Ruled border around the edge (classic). On unless false. */
  frame?: boolean
  /** Shapes the ragged coast and the paper stains; change it for a different hand. */
  seed?: number
  land?: LandStroke[]
  scene?: Scene
  /** Battle and town maps: the ground everything starts on, and what's been painted over it. */
  groundBase?: GroundId
  ground?: GroundStroke[]
  /** Battle maps: rooms and passages, and whether what's outside them is solid rock (a dungeon) or the ground. */
  rooms?: RoomStroke[]
  outside?: 'rock' | 'ground'
  /**
   * Battle maps: walls and fences built from a map pack's tiles, one tile to a square, joining up
   * with the squares next to them (src/packs/tiles.ts). Keyed by "column,row"; the value is the
   * set (a pack asset name), with "|door" for a doorway or "|broken" for a broken stretch.
   */
  tiles?: Record<string, string>
  /** Town maps: buildings, walls and trees stand up off the plan, seen from above at an angle, instead of straight down. */
  birdsEye?: boolean
  hidden?: LayerId[]
  locked?: LayerId[]
  /**
   * Drawn on top of an uploaded picture ("Draw on this map"): that picture (a file id) is drawn
   * first, in place of the land, sea or ground, and the drawing goes over it. It stays the GM's own:
   * players get the map's picture (or the players' copy) with it inside, never the file itself.
   */
  underlay?: { imageId: string }
}

/** The uploaded picture a map is drawn on, if it is (Drawing.underlay). */
export const underlayOf = (m: { drawing?: Pick<Drawing, 'underlay'> }) => m.drawing?.underlay?.imageId || undefined

export const LAYERS: { id: LayerId; label: string }[] = [
  { id: 'land', label: 'Land & sea' },
  { id: 'rivers', label: 'Rivers' },
  { id: 'paths', label: 'Roads & borders' },
  { id: 'objects', label: 'Objects' },
  { id: 'labels', label: 'Labels' },
]

export const layerOf = (s: Shape): LayerId =>
  s.kind === 'area' ? 'land' : s.kind === 'line' ? (s.style === 'river' ? 'rivers' : 'paths') : s.kind === 'label' ? 'labels' : 'objects'

export const emptyDrawing = (background: Background, scene: Scene = 'world', groundBase: GroundId = 'grass'): Drawing => {
  const seed = 1 + Math.floor(Math.random() * 99999)
  const style = 'classic'
  if (scene === 'battle')
    return { background, grid: 'square', gridSize: 70, shapes: [], style, scene, look: 'colour', biome: 'temperate', shadows: true, frame: false, seed, groundBase, ground: [] }
  if (scene === 'city')
    return { background, grid: 'none', gridSize: CITY_GRID, shapes: [], style, scene, look: 'parchment', biome: 'temperate', shadows: true, frame: true, seed, groundBase, ground: [], land: [] }
  return { background, grid: 'none', gridSize: 70, shapes: [], style, look: 'parchment', biome: 'temperate', shadows: true, frame: true, seed, land: [] }
}

/** The kind a picture most likely is: a battle map if it has squares, else a world map. */
export const likelyScene = (map: { grid?: { size: number } }): Scene => (map.grid && map.grid.size > 0 ? 'battle' : 'world')

/** The drawing an uploaded picture starts with: nothing on it yet, the picture underneath, no border or grid of its own. */
export function drawingOn(map: { imageId: string; grid?: { size: number } }, scene: Scene): Drawing {
  const squares = map.grid && map.grid.size > 0 ? map.grid.size : 70
  return {
    ...emptyDrawing('parchment', scene, 'grass'),
    // the picture has its own squares (or Map settings draws them), so the drawing draws none
    grid: 'none',
    gridSize: scene === 'battle' ? squares : scene === 'city' ? CITY_GRID : 70,
    look: scene === 'world' ? 'parchment' : 'colour',
    frame: false,
    underlay: { imageId: map.imageId },
  }
}

/**
 * An old flat-colour drawing as a hand-inked one. Its shapes all carry over: painted areas become
 * land or ground, symbols become pieces. A map with a grid was most likely a battle map.
 */
export function toClassic(d: Drawing): Drawing {
  if (d.style === 'classic') return d
  const scene: Scene = d.scene ?? (d.grid !== 'none' ? 'battle' : 'world')
  const groundBase: GroundId = d.background === 'stone' ? 'paving' : d.background === 'sea' ? 'water' : 'grass'
  return {
    look: scene === 'battle' ? 'colour' : 'parchment',
    biome: 'temperate',
    shadows: true,
    frame: scene !== 'battle',
    seed: 1 + Math.floor(Math.random() * 99999),
    groundBase,
    ...d,
    style: 'classic',
    scene,
  }
}

/** What the id of a piece, room or stroke may look like (the app's own are all like this). */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/

type Loose = Record<string, unknown>
const isLoose = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPoint = (p: unknown): p is Point => Array.isArray(p) && isNum(p[0]) && isNum(p[1])
const pointList = (v: unknown) => (Array.isArray(v) ? v.filter(isPoint) : [])
const word = (v: unknown) => (typeof v === 'string' ? v : isNum(v) ? String(v) : '')

/**
 * A drawing from outside this device (someone else's backup, or another device through sync) made
 * safe to open. A piece, room or stroke whose id isn't plain letters and digits gets a new one (made
 * from where it sits, so every device makes the same one), and parts of the wrong kind are put right:
 * points that aren't numbers are left out, a list that isn't one is emptied, text becomes text.
 * Kinds of things this version doesn't know are kept as they are, and a drawing the app made comes
 * back the same. Something that isn't a drawing at all gives undefined.
 */
export function cleanDrawing(d: unknown): Drawing | undefined {
  if (!isLoose(d)) return undefined
  const out: Loose = { ...d, shapes: [] }
  const list = (key: 'shapes' | 'rooms' | 'land' | 'ground', fix: (x: Loose) => void) => {
    const was = d[key]
    if (key !== 'shapes' && was === undefined) return
    out[key] = (Array.isArray(was) ? was : []).flatMap((x: unknown, i: number) => {
      if (!isLoose(x)) return []
      const y = { ...x }
      if (isNum(y.id)) y.id = String(y.id)
      if (typeof y.id !== 'string' || !SAFE_ID.test(y.id)) y.id = `fixed-${key}-${i}`
      fix(y)
      return [y]
    })
  }
  list('shapes', (s) => {
    if (s.kind === 'area' || s.kind === 'line' || s.points !== undefined) s.points = pointList(s.points)
    if (s.kind === 'stamp' || s.kind === 'label' || s.kind === 'asset') {
      if (!isPoint(s.at)) s.at = [0, 0]
      if (!isNum(s.size)) s.size = 32
    }
    if (s.kind === 'label') s.text = word(s.text)
    if (s.kind === 'label' && s.ink !== undefined && !hexColour(s.ink)) delete s.ink
    if (s.kind === 'asset') s.asset = word(s.asset)
    if (s.kind === 'stamp') s.stamp = word(s.stamp)
    if (s.curve != null) s.curve = pointList(s.curve)
  })
  const stroke = (s: Loose) => {
    s.points = pointList(s.points)
    if (s.size != null && !isNum(s.size)) s.size = 40
    if (s.found !== undefined && typeof s.found !== 'string') delete s.found
    if (s.fill !== undefined && s.fill !== true) delete s.fill
  }
  list('rooms', stroke)
  list('land', stroke)
  list('ground', (s) => {
    stroke(s)
    if (typeof s.ground !== 'string') s.ground = 'grass'
  })
  for (const key of ['hidden', 'locked'] as const) {
    const was = d[key]
    if (was !== undefined) out[key] = Array.isArray(was) ? was.filter((x) => typeof x === 'string') : []
  }
  if (!isNum(d.gridSize)) out.gridSize = 70
  if (d.colours !== undefined) {
    const own = mapColours(d as Pick<Drawing, 'colours'>)
    if (Object.keys(own).length) out.colours = own
    else delete out.colours
  }
  if (d.groundBase !== undefined && typeof d.groundBase !== 'string') delete out.groundBase
  if (d.tiles !== undefined) out.tiles = isLoose(d.tiles) ? Object.fromEntries(Object.entries(d.tiles).filter(([, v]) => typeof v === 'string')) : {}
  if (d.underlay !== undefined) {
    const id = isLoose(d.underlay) ? d.underlay.imageId : undefined
    if (typeof id === 'string' && SAFE_ID.test(id)) out.underlay = { imageId: id }
    else delete out.underlay
  }
  return out as unknown as Drawing
}

/** Smooth closed or open path through the points (Catmull-Rom converted to Béziers). */
export function pathFor(points: Point[], closed: boolean, smooth: boolean) {
  if (points.length < 2) return ''
  const f = (n: number) => Math.round(n * 10) / 10
  if (!smooth || points.length < 3) {
    return `M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')}${closed ? ' Z' : ''}`
  }
  const p = (i: number) => (closed ? points[(i + points.length) % points.length] : points[Math.max(0, Math.min(points.length - 1, i))])
  let d = `M${f(points[0][0])} ${f(points[0][1])}`
  const n = closed ? points.length : points.length - 1
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)]
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`
  }
  return d + (closed ? ' Z' : '')
}

/** Ramer–Douglas–Peucker: drops points that barely change the shape, so freehand strokes stay light. */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points
  const dist = ([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point) => {
    const dx = x2 - x1
    const dy = y2 - y1
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
  }
  let max = 0
  let idx = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = dist(points[i], points[0], points[points.length - 1])
    if (d > max) {
      max = d
      idx = i
    }
  }
  if (max <= tolerance) return [points[0], points[points.length - 1]]
  return [...simplify(points.slice(0, idx + 1), tolerance).slice(0, -1), ...simplify(points.slice(idx), tolerance)]
}
