import { generateNpc, generateShop, generateTavern, npcFields, npcMarkdown, type GeneratedNpc, type GeneratedPlace } from './generators'
import { saidFor, type Telling } from './generatorWords'
import type { MenuCoins } from './menu/menu'
import { CITY_GRID, type Drawing, type GroundStroke, type Point, type RoomStroke, type Shape } from './mapDrawing'
import { alongside, face, label, line, piece, rng, Room, scatter } from './example/maps/draw'
import { capital, personWords, withA } from './saying'
import { generateTreasure, treasureMarkdown } from './treasure'
import { generateName } from './names'
import { scaleOf } from './mapArt/geometry'

/**
 * One-click sites: a dungeon or a village, drawn as an editable map (the same drawing the map
 * builder makes) with what's in it written out as pages, to be pinned on the map. Nothing here
 * touches the database: src/siteGeneratorsPanel.tsx saves what these sums give back.
 *
 * The same seed always makes the same site, so a test (or a GM who liked one) gets it again.
 */

export type SiteSize = 'small' | 'medium' | 'large'

/** A monster for a room: from the game's own open rules where the app has them. */
export interface Foe {
  name: string
  ac?: string
  /** Daggerheart's adversaries have a Difficulty rather than an AC. */
  difficulty?: string
  hp?: string
  /** "Pathfinder Monster Core", "the D&D SRD". */
  from?: string
}

/** A page the site makes, and where its pin goes on the map (drawing pixels, y down). */
export interface SitePage {
  key: string
  name: string
  summary: string
  body: string
  type: 'location' | 'npc' | 'shop' | 'item'
  /** Inside which other page of the site, by key (none = inside the site's own page). */
  parent?: string
  /** Where its pin goes; none = no pin. */
  at?: Point
  /** The number on the map's key. */
  number?: number
  fields?: { key: string; value: string }[]
  /** What sort of building it is (tavern, shop, temple, house), as its tags: its pin's picture goes by it (src/pinGlyph.ts). */
  tags?: string[]
  /** Shop stock: item pages held by the page with this key. */
  heldBy?: string
  price?: string
}

export interface Site {
  name: string
  summary: string
  /** The site's own page. */
  body: string
  drawing: Drawing
  width: number
  height: number
  pages: SitePage[]
}

// ---------- dungeons ----------

const G = 70

const DUNGEON_SIZES: Record<SiteSize, { cols: number; rows: number; rooms: number }> = {
  small: { cols: 24, rows: 17, rooms: 6 },
  medium: { cols: 30, rows: 21, rooms: 9 },
  large: { cols: 38, rows: 27, rooms: 13 },
}

type Pick = { asset: string; size: number; n: [number, number] }
interface RoomKind {
  name: string
  said: string[]
  pieces: Pick[]
  /** How likely foes are here. */
  foes: number
  ground?: GroundStroke['ground']
  treasure?: boolean
}

const ROOM_KINDS: RoomKind[] = [
  { name: 'Guard room', said: ['A table of dice and mugs, the chairs pushed back in a hurry.', 'Arrow slits look out over the way in.'], pieces: [{ asset: 'bm-table', size: 1.2, n: [1, 1] }, { asset: 'dg-weapon-rack', size: 1, n: [1, 2] }, { asset: 'dg-brazier', size: 0.7, n: [0, 1] }], foes: 0.8 },
  { name: 'Barracks', said: ['Rows of straw pallets, some still warm.', 'Bedrolls and kit bags along the walls; it smells of old smoke.'], pieces: [{ asset: 'dg-bed', size: 1, n: [2, 4] }, { asset: 'bm-chest', size: 0.6, n: [1, 2] }], foes: 0.7 },
  { name: 'Shrine', said: ['Candle stubs crowd a stone altar under a defaced carving.', 'An altar stained dark; the air is cold and still.'], pieces: [{ asset: 'dg-altar', size: 1.5, n: [1, 1] }, { asset: 'dg-brazier', size: 0.7, n: [2, 2] }], foes: 0.4 },
  { name: 'Crypt', said: ['Stone coffins line the walls, their lids carved with worn faces.', 'Dust lies thick on the sarcophagi, except on one.'], pieces: [{ asset: 'dg-sarcophagus', size: 1.6, n: [2, 4] }, { asset: 'dg-bones', size: 0.9, n: [0, 2] }], foes: 0.6 },
  { name: 'Library', said: ['Shelves of rotting books; a reading desk still holds an open ledger.', 'The shelves lean together; something has been nesting in the paper.'], pieces: [{ asset: 'dg-bookshelf', size: 1.4, n: [2, 4] }, { asset: 'bm-table', size: 1, n: [1, 1] }], foes: 0.3, treasure: true },
  { name: 'Storeroom', said: ['Crates and barrels stacked to the ceiling, most of them broken open.', 'Sacks of mouldy grain and a few barrels that still slosh.'], pieces: [{ asset: 'bm-crate', size: 0.5, n: [3, 6] }, { asset: 'bm-barrel', size: 0.45, n: [2, 4] }, { asset: 'bm-sacks', size: 0.6, n: [1, 2] }], foes: 0.3, treasure: true },
  { name: 'Prison cells', said: ['Iron cages along one wall; one door hangs open.', 'Chains on the walls, and scratch marks counting days.'], pieces: [{ asset: 'dg-cage', size: 1, n: [2, 3] }, { asset: 'dg-bones', size: 0.8, n: [0, 1] }], foes: 0.5 },
  { name: 'Throne room', said: ['A great chair on a dais at the far end, facing the door.', 'Tattered banners above a cracked throne.'], pieces: [{ asset: 'dg-throne', size: 1.2, n: [1, 1] }, { asset: 'dg-pillar', size: 0.8, n: [2, 4] }, { asset: 'dg-rug', size: 2, n: [1, 1] }], foes: 0.9, treasure: true },
  { name: 'Flooded hall', said: ['Black water up to the knee; something ripples at the far end.', 'Water drips from the ceiling into a wide, still pool.'], pieces: [{ asset: 'dg-pillar', size: 0.8, n: [2, 4] }], foes: 0.5, ground: 'water' },
  { name: 'Armoury', said: ['Empty racks, and a few rusted blades no one wanted.', 'Racks of spears and a grindstone with fresh sparks on it.'], pieces: [{ asset: 'dg-weapon-rack', size: 1, n: [2, 3] }, { asset: 'bm-barrel', size: 0.45, n: [0, 2] }], foes: 0.5, treasure: true },
  { name: 'Kitchen', said: ['A cold hearth, a cauldron and the smell of something gone bad.', 'Pots and knives; the fire is still warm.'], pieces: [{ asset: 'dg-cauldron', size: 0.9, n: [1, 1] }, { asset: 'bm-table', size: 1.1, n: [1, 2] }, { asset: 'bm-barrel', size: 0.45, n: [1, 2] }], foes: 0.4 },
  { name: 'Ritual chamber', said: ['A circle is cut into the floor, its lines filled with something dark.', 'Candles burnt down round a circle of runes.'], pieces: [{ asset: 'dg-magic-circle', size: 2.4, n: [1, 1] }, { asset: 'dg-brazier', size: 0.7, n: [2, 4] }], foes: 0.6, ground: 'paving' },
  { name: 'Collapsed hall', said: ['Half the ceiling has come down; the rest creaks.', 'Rubble chokes one end; light leaks through a crack above.'], pieces: [{ asset: 'dg-rubble', size: 1.4, n: [2, 4] }, { asset: 'dg-pillar', size: 0.8, n: [0, 2] }], foes: 0.3 },
  { name: 'Well room', said: ['An old well in the middle, its rope long gone.', 'A shaft drops into the dark; cold air breathes up from it.'], pieces: [{ asset: 'bm-well', size: 0.8, n: [1, 1] }, { asset: 'bm-barrel', size: 0.45, n: [0, 2] }], foes: 0.3 },
  { name: 'Pit room', said: ['A wide pit fills the middle of the room, with a narrow ledge round it.', 'The floor falls away into a pit; something glints at the bottom.'], pieces: [{ asset: 'dg-pit', size: 2, n: [1, 1] }], foes: 0.4 },
]
const ENTRANCE: RoomKind = { name: 'Entrance', said: ['Worn steps lead down into the dark; the air smells of damp stone.', 'The stair ends in a bare hall; footprints in the dust go both ways.'], pieces: [{ asset: 'dg-stairs', size: 1.4, n: [1, 1] }, { asset: 'dg-torch', size: 0.5, n: [0, 2] }], foes: 0.4 }
const SECRET: RoomKind = { name: 'Hidden vault', said: ['A small, dry room nobody has opened in years.', 'Dust, cobwebs and a heavy chest.'], pieces: [{ asset: 'bm-chest', size: 0.7, n: [1, 2] }], foes: 0, treasure: true }

const TRAPS = [
  'A pressure plate in the middle of the floor drops a portcullis behind the party.',
  'A tripwire at ankle height sets off darts from the walls.',
  'The floor tilts into a hidden pit, ten feet deep.',
  'A rune on the door bursts into flame when touched.',
  'A loose stone in the ceiling falls when the door opens.',
  'Poisoned needles in the lock of the chest.',
]

const DUNGEON_NAME_A = ['Sunken', 'Forgotten', 'Weeping', 'Hollow', 'Black', 'Drowned', 'Silent', 'Broken', 'Ashen', 'Howling', 'Bitter', 'Gloom']
const DUNGEON_NAME_B = ['Crypt', 'Vaults', 'Halls', 'Barrow', 'Warrens', 'Catacombs', 'Keep', 'Mines', 'Cellars', 'Sanctum', 'Undercroft', 'Tombs']

interface Cell { x: number; y: number; w: number; h: number }
interface DRoom extends Cell { n: number; kind: RoomKind; secret?: boolean }
type Side = 'north' | 'south' | 'east' | 'west'
interface Way { a: number; b: number; door: Point; turn: number; side: Side; secret?: boolean; asset: string }

const mid = (r: Cell) => [r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2)] as const
const px = (cx: number, cy: number): Point => [(cx + 0.5) * G, (cy + 0.5) * G]

/**
 * A dungeon: rooms dug out of rock and joined by passages with doors, one hidden room behind a
 * secret door (only the GM sees it until it's found), a trap, treasure, and foes from `foes`.
 */
export function generateDungeon(size: SiteSize, foes: Foe[], seed = Math.floor(Math.random() * 1e9), name?: string, o?: Telling): Site {
  const r = rng(seed)
  const pickOf = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1))
  const { cols, rows, rooms: want } = DUNGEON_SIZES[size]
  const W = cols * G
  const H = rows * G
  const title = name?.trim() || `The ${pickOf(DUNGEON_NAME_A)} ${pickOf(DUNGEON_NAME_B)}`

  // ---- rooms, kept two squares apart ----
  const placed: Cell[] = []
  const clear = (c: Cell, gap = 2) => placed.every((o) => c.x + c.w + gap <= o.x || o.x + o.w + gap <= c.x || c.y + c.h + gap <= o.y || o.y + o.h + gap <= c.y)
  // Two squares between rooms; where that leaves too few, smaller rooms closer together.
  for (let tries = 0; tries < 2400 && placed.length < want; tries++) {
    const late = tries > 1200
    const w = between(3, late ? 5 : 7)
    const h = between(3, late ? 4 : 6)
    const c = { x: between(1, cols - w - 1), y: between(2, rows - h - 1), w, h }
    if (clear(c, late ? 1 : 2)) placed.push(c)
  }
  // The entrance is the room furthest west; the rest are numbered from it, nearest first.
  placed.sort((a, b) => a.x - b.x)
  const [first, ...rest] = placed
  const order = [first]
  while (rest.length) {
    const last = order[order.length - 1]
    rest.sort((a, b) => Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y))
    order.push(rest.shift()!)
  }
  // ---- joined up: the shortest tree, and a loop or two so it isn't all dead ends ----
  const dist = (a: Cell, b: Cell) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1])
  const tree: [number, number][] = []
  const inTree = new Set([0])
  while (inTree.size < order.length) {
    let best: [number, number, number] | undefined
    for (const i of inTree)
      for (let j = 0; j < order.length; j++) if (!inTree.has(j)) {
        const d = dist(order[i], order[j])
        if (!best || d < best[2]) best = [i, j, d]
      }
    tree.push([best![0], best![1]])
    inTree.add(best![1])
  }
  // ---- the hidden vault: a dead end (not the entrance) becomes a small room behind a secret door, numbered last ----
  const ends = order.map((_, i) => i).filter((i) => i > 0 && tree.filter(([a, b]) => a === i || b === i).length === 1)
  const hid = ends.length ? ends[Math.floor(r() * ends.length)] : -1
  const renum = order.map((_, i) => i).filter((i) => i !== hid)
  if (hid >= 0) {
    renum.push(hid)
    // no bigger than a 3 by 3 vault, in the middle of where the room was
    const c = order[hid]
    const w = Math.min(c.w, 3)
    const h = Math.min(c.h, 3)
    order[hid] = { x: c.x + Math.floor((c.w - w) / 2), y: c.y + Math.floor((c.h - h) / 2), w, h }
  }
  const at = new Map(renum.map((old, i) => [old, i]))
  const kinds = [...ROOM_KINDS].sort(() => r() - 0.5)
  const rooms: DRoom[] = renum.map((old, i) =>
    old === hid ? { ...order[old], n: i + 1, kind: SECRET, secret: true } : { ...order[old], n: i + 1, kind: i === 0 ? ENTRANCE : kinds[(i - 1) % kinds.length] },
  )
  const links: [number, number][] = tree.map(([a, b]) => [at.get(a)!, at.get(b)!])
  const extra: [number, number, number][] = []
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++)
      if (!rooms[i].secret && !rooms[j].secret && !links.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) extra.push([i, j, dist(rooms[i], rooms[j])])
  extra.sort((a, b) => a[2] - b[2])
  for (const [i, j] of extra.slice(0, size === 'small' ? 1 : 2)) links.push([i, j])
  // ---- passages and their doors ----
  const strokes: RoomStroke[] = []
  const shapes: Shape[] = []
  let k = 0
  const id = (p: string) => `${p}-${k++}`
  const dig = (shape: RoomStroke['shape'], points: Point[], gm?: boolean, size?: number) => strokes.push({ id: id('room'), mode: 'dig', shape, points, ...(size ? { size } : {}), ...(gm ? { gm: true } : {}) })
  for (const room of rooms) dig('rect', [[room.x * G, room.y * G], [(room.x + room.w) * G, (room.y + room.h) * G]], room.secret)

  const ways: Way[] = []
  const doorAsset = () => { const d = r(); return d < 0.62 ? 'dg-door' : d < 0.86 ? 'dg-arch' : d < 0.95 ? 'dg-double-door' : 'dg-portcullis' }
  /** The door where a passage at column/row `at` leaves room `from` on `side`. */
  const doorOn = (from: Cell, side: Side, at: number): { door: Point; turn: number } =>
    side === 'east' ? { door: [(from.x + from.w) * G, (at + 0.5) * G], turn: 90 }
    : side === 'west' ? { door: [from.x * G, (at + 0.5) * G], turn: 90 }
    : side === 'south' ? { door: [(at + 0.5) * G, (from.y + from.h) * G], turn: 0 }
    : { door: [(at + 0.5) * G, from.y * G], turn: 0 }
  const across = (a: Cell, b: Cell) => [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w) - 1] as const
  const down = (a: Cell, b: Cell) => [Math.max(a.y, b.y), Math.min(a.y + a.h, b.y + b.h) - 1] as const
  for (const [i, j] of links) {
    const A = rooms[i]
    const B = rooms[j]
    const secret = !!(A.secret || B.secret)
    const asset = secret ? 'gm-secret-door' : doorAsset()
    const way = (from: DRoom, to: DRoom, side: Side, at: number) => {
      const { door, turn } = doorOn(from, side, at)
      // The secret door is drawn on the side of the room the party can reach.
      ways.push({ a: from.n, b: to.n, door, turn, side, secret, asset: secret && from.secret ? '' : asset })
    }
    const [x0, x1] = across(A, B)
    const [y0, y1] = down(A, B)
    if (x0 <= x1) {
      // one above the other: a straight passage down
      const c = between(x0, x1)
      const [top, bottom] = A.y < B.y ? [A, B] : [B, A]
      dig('corridor', [px(c, top.y + top.h - 1), px(c, bottom.y)], secret, G)
      way(top, bottom, 'south', c)
      way(bottom, top, 'north', c)
    } else if (y0 <= y1) {
      const c = between(y0, y1)
      const [left, right] = A.x < B.x ? [A, B] : [B, A]
      dig('corridor', [px(left.x + left.w - 1, c), px(right.x, c)], secret, G)
      way(left, right, 'east', c)
      way(right, left, 'west', c)
    } else {
      // round a corner: out of A east or west along its middle row, then north or south into B
      const [ax, ay] = mid(A)
      const [bx, by] = mid(B)
      dig('corridor', [px(ax, ay), px(bx, ay), px(bx, by)], secret, G)
      way(A, B, bx > ax ? 'east' : 'west', ay)
      way(B, A, by > ay ? 'north' : 'south', bx)
    }
  }
  // Doors: one at each end, but the second of two at the same spot is left out; a secret one only where it's found.
  const doorAt = new Set<string>()
  for (const w of ways) {
    if (!w.asset) continue
    const key = `${Math.round(w.door[0])},${Math.round(w.door[1])}`
    if (doorAt.has(key)) continue
    doorAt.add(key)
    shapes.push(piece(id(w.asset), w.asset, w.door, w.asset === 'dg-double-door' ? 2 * G : G, between(1, 1e9), between(0, 7), w.turn))
  }

  // ---- what's in each room ----
  const ground: GroundStroke[] = []
  const taken: [number, number, number][] = []
  const trapRoom = rooms[between(1, Math.max(1, rooms.length - 1))]
  const treasureRooms = new Set(rooms.filter((x) => x.kind.treasure).map((x) => x.n))
  const pages: SitePage[] = []
  const foeLine = (f: Foe, n: number) => `${n > 1 ? `${n} × ` : ''}**${f.name}**${f.ac || f.difficulty || f.hp ? ` (${[f.ac ? (/^EAC/.test(f.ac) ? f.ac : `AC ${f.ac}`) : f.difficulty && `Difficulty ${f.difficulty}`, f.hp && `HP ${f.hp}`].filter(Boolean).join(', ')})` : ''}${f.from ? `, ${f.from}` : ''}`
  for (const room of rooms) {
    const [cx, cy] = [(room.x + room.w / 2) * G, (room.y + room.h / 2) * G]
    // The room's pin sits in the middle with its number (the picture has none of its own: it was said twice, WORLDBUILDING-16), so nothing else goes there.
    taken.push([cx, cy, 0.45 * G])
    for (const p of room.kind.pieces) {
      const count = between(p.n[0], p.n[1])
      for (let i = 0; i < count; i++) {
        const rad = (p.size * G) / 2
        // The room's own pieces (the stairs down, the altar) always go in, in the clearest spot found; extras only where there's room.
        let best: [number, number, number] | undefined
        for (let t = 0; t < 40; t++) {
          const x = room.x * G + rad + 8 + r() * Math.max(1, room.w * G - 2 * rad - 16)
          const y = room.y * G + rad + 8 + r() * Math.max(1, room.h * G - 2 * rad - 16)
          const gap = Math.min(...taken.map(([a, b, c]) => Math.hypot(a - x, b - y) - c - rad * 0.7))
          if (!best || gap > best[2]) best = [x, y, gap]
          if (gap >= 0) break
        }
        if (!best || (best[2] < 0 && i >= p.n[0])) continue
        taken.push([best[0], best[1], rad * 0.7])
        shapes.push(piece(id(p.asset), p.asset, [Math.round(best[0]), Math.round(best[1])], Math.round(p.size * G), between(1, 1e9), between(0, 7), Math.floor(r() * 4) * 90))
      }
    }
    if (room.kind.ground) ground.push({ id: id('ground'), ground: room.kind.ground, size: Math.min(room.w, room.h) * G * 0.9, points: [[cx - (room.w / 4) * G, cy], [cx + (room.w / 4) * G, cy]], inside: true })
    const isTrap = room === trapRoom
    if (isTrap) shapes.push(piece(id('gm-trap'), 'gm-trap', [Math.round(cx + G), Math.round(cy)], Math.round(0.8 * G), between(1, 1e9), between(0, 7)))
    if (room.secret) shapes.push(piece(id('gm-treasure'), 'gm-treasure', [Math.round(cx), Math.round(cy + G)], Math.round(0.7 * G), between(1, 1e9), between(0, 7)))

    // the room's page
    const here: string[] = []
    here.push(`> ${pickOf(room.kind.said)}`)
    if (room.kind.foes > r() && foes.length) {
      const f = pickOf(foes)
      here.push(`### ${o?.building ? 'Creatures' : 'Foes'}\n- ${foeLine(f, between(1, 4))}`)
    }
    if (treasureRooms.has(room.n)) here.push(`### Treasure\n${treasureMarkdown(generateTreasure(room.secret ? 'chest' : 'stash', o))}`)
    const out = ways.filter((w) => w.a === room.n)
    const wayText = (w: Way) => {
      const to = rooms[w.b - 1]
      const door = w.secret ? 'a secret door' : w.asset === 'dg-arch' ? 'an archway' : w.asset === 'dg-portcullis' ? 'a portcullis' : w.asset === 'dg-double-door' ? 'double doors' : 'a door'
      return `- ${door[0].toUpperCase()}${door.slice(1)} on the ${w.side} wall, to ${to.n}. ${to.kind.name}`
    }
    const open = out.filter((w) => !w.secret)
    const hidden = out.filter((w) => w.secret)
    if (open.length) here.push(`### Ways on\n${open.map(wayText).join('\n')}`)
    const gm: string[] = []
    if (hidden.length) gm.push(`${hidden.map(wayText).join('\n')}\n- Found by searching the wall (${o?.building ? 'easy to miss' : 'a hard check'}); it swings in on a pivot.`)
    if (isTrap) gm.push(`**Trap:** ${saidFor(pickOf(TRAPS), o)} (marked on your map; ${o?.building ? 'readers' : 'players'} don’t see the mark).`)
    if (gm.length) here.push(`:::gm\n${gm.join('\n')}\n:::`)
    pages.push({
      key: `room-${room.n}`,
      name: `${title} ${room.n}: ${room.kind.name}`,
      // The kind is in the name, which stands beside this line everywhere: said once (WORLDBUILDING-16).
      summary: `${room.w * 5} by ${room.h * 5} ft${room.secret ? ', hidden' : ''}`,
      body: here.join('\n\n'),
      type: 'location',
      at: [cx, cy + 0.2 * G],
      number: room.n,
    })
  }

  shapes.push(label(id('title'), title, [W / 2, G * 0.55], 30, 'title'))
  const drawing: Drawing = {
    background: 'stone',
    grid: 'square',
    gridSize: G,
    shapes,
    style: 'classic',
    scene: 'battle',
    look: 'colour',
    biome: 'temperate',
    shadows: true,
    frame: false,
    seed: 1 + (seed % 99999),
    groundBase: 'floor',
    ground,
    rooms: strokes,
    outside: 'rock',
  }
  const shown = rooms.filter((x) => !x.secret)
  return {
    name: title,
    summary: `A dungeon of ${shown.length} rooms (and one hidden)`,
    body: [
      `A dungeon of ${shown.length} rooms on 5 ft squares. Its map is in Atlas › Maps, with a pin on each room; each room has its own page here, with what’s in it.`,
      `### Rooms\n${shown.map((x) => `- ${x.n}. ${x.kind.name}`).join('\n')}`,
      `:::gm\n${rooms.filter((x) => x.secret).map((x) => `- ${x.n}. ${x.kind.name}: behind a secret door; only you see it on the map until you show it.`).join('\n')}\n- The trap is in ${trapRoom.n}. ${trapRoom.kind.name}.\n:::`,
    ].join('\n\n'),
    drawing,
    width: W,
    height: H,
    pages,
  }
}

// ---------- villages ----------

const VILLAGE_SIZES: Record<SiteSize, { w: number; h: number; houses: number }> = {
  small: { w: 1600, h: 1100, houses: 20 },
  medium: { w: 2000, h: 1400, houses: 32 },
  large: { w: 2600, h: 1800, houses: 50 },
}

export const TEMPLE_GODS = ['the harvest mother', 'the lantern-bearer', 'the drowned king', 'the twin moons', 'the hearth and the road', 'the old stone gods']
export const TEMPLE_SECRETS = ['The offering box has been robbed twice this month.', 'The old priest keeps a key to a crypt no one else knows about.', 'Someone has been leaving black candles on the altar at night.']
export const VILLAGE_TROUBLE = [
  'Sheep go missing from the high fields, and no one has found a single bone.',
  'The well water has turned bitter since the last full moon.',
  'A stranger has paid the inn for a month in old coin and never leaves his room.',
  'The miller’s boy swears he saw lights in the barrow on the hill.',
  'Two families have stopped speaking over a field boundary, and it is turning ugly.',
  'Tax collectors are due, and the village chest is empty.',
]

/**
 * A village: a road through, a lane across it, a market square with a well, houses along the
 * streets, a tavern, a temple, a shop and the elder's house (each a page with its people), and
 * fields and trees round about. Town-plan scale: 5 ft is 7 px.
 */
export function generateVillage(size: SiteSize, seed = Math.floor(Math.random() * 1e9), name?: string, coins?: MenuCoins, o?: Telling): Site {
  const r = rng(seed)
  const pickOf = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const { w: W, h: H, houses: wantHouses } = VILLAGE_SIZES[size]
  const title = name?.trim() || generateName('place', 'common')
  const shapes: Shape[] = []
  let k = 0
  const id = (p: string) => `${p}-${k++}`
  const put = (asset: string, at: Point, size: number, variant: number, turn = 0) => shapes.push(piece(id(asset), asset, at, Math.round(size), 1 + Math.floor(r() * 1e9), variant, turn))
  const room = new Room()
  // where the frame's inner line runs (drawFrame in src/mapArt/classic.ts): the name and the fields stay inside it
  const frame = 21 * scaleOf(W, H)
  const titleY = Math.round(frame + 42)

  // ---- the road through, the lane across, the square where they meet ----
  const wob = () => (r() - 0.5) * H * 0.08
  const roadY = H * (0.45 + (r() - 0.5) * 0.1)
  const road: Point[] = [[-30, roadY + wob()], [W * 0.25, roadY + wob()], [W * 0.5, roadY], [W * 0.75, roadY + wob()], [W + 30, roadY + wob()]].map(([x, y]) => [Math.round(x), Math.round(y)])
  const square: Point = road[2]
  const laneX = square[0]
  const lane: Point[] = [[laneX + wob(), H * 0.12], [laneX, square[1]], [laneX + wob(), H * 0.88]].map(([x, y]) => [Math.round(x), Math.round(y)])
  const street = (pts: Point[], width: number) => shapes.push({ ...line(id('street'), 'street', pts, true), width } as Shape)
  street(road, 26)
  street(lane, 18)
  room.takeLine(road, 14)
  room.takeLine(lane, 10)
  // a back lane on bigger villages
  let back: Point[] | undefined
  if (size !== 'small') {
    const bx = W * (r() < 0.5 ? 0.25 : 0.72)
    // (it starts on the road itself, which bends away from its middle height)
    const next = road.findIndex((p) => p[0] >= bx)
    const [p, q] = [road[next - 1], road[next]]
    back = [[Math.round(bx), Math.round(p[1] + ((q[1] - p[1]) * (bx - p[0])) / (q[0] - p[0]))], [Math.round(bx + (r() - 0.5) * 120), Math.round(roadY + H * 0.3)]]
    street(back, 14)
    room.takeLine(back, 8)
  }
  const ground: GroundStroke[] = [{ id: id('ground'), ground: 'paving', size: 170, points: [square] }]
  room.take(square[0], square[1], 80)
  room.takeText(W / 2, titleY, 360, 60) // the village's name
  put('bm-well', [square[0] - 30, square[1] - 30], 22, 3)

  // ---- the four places that matter, on the square ----
  const tavern = generateTavern(coins, undefined, o)
  const shop = generateShop({ kind: pickOf(['blacksmith', 'general store', 'general store', 'alchemist']), town: 'village', prices: 'fair', stock: 'some' }, [], o)
  const priest = generateNpc('priest', o)
  const elder = generateNpc(pickOf(['farmer', 'merchant', 'noble']), o)
  const god = pickOf(TEMPLE_GODS)
  const spots: { key: string; asset: string; size: number; side: 1 | -1; along: number; on: Point[] }[] = [
    { key: 'tavern', asset: 'ct-manor', size: 140, side: -1, along: 0.42, on: road },
    { key: 'temple', asset: 'ct-cathedral', size: 112, side: 1, along: 0.6, on: road },
    { key: 'shop', asset: 'ct-guildhall', size: 124, side: 1, along: 0.36, on: road },
    { key: 'elder', asset: 'ct-manor', size: 124, side: -1, along: 0.25, on: lane },
  ]
  const at: Record<string, Point> = {}
  const roadLen = (pts: Point[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0)
  for (const s of spots) {
    const len = roadLen(s.on)
    const base = s.along * len
    let done = false
    for (let t = 0; t < 12 && !done; t++) {
      const along = base + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 40
      const got = alongside(s.on, s.side, s.size * 0.55 + 16, 1, along, along)[0]
      if (!got || !room.free(got.at[0], got.at[1], s.size * 0.42)) continue
      put(s.asset, got.at, s.size, Math.floor(r() * 8), got.turn)
      room.take(got.at[0], got.at[1], s.size * 0.5)
      at[s.key] = got.at
      done = true
    }
  }
  put('ct-market', [square[0] + 40, square[1] + 40], 92, Math.floor(r() * 8), face([square[0] + 40, square[1] + 40], square))
  room.take(square[0] + 40, square[1] + 40, 40)
  const signAt: Point = [square[0] + 64, square[1] + 106] // its name, under the stalls and beside the lane
  room.takeText(signAt[0], signAt[1], 100, 20)

  // ---- houses along the streets ----
  let houses = 0
  const rows: [Point[], 1 | -1][] = [[road, 1], [road, -1], [lane, 1], [lane, -1], ...(back ? ([[back, 1], [back, -1]] as [Point[], 1 | -1][]) : [])]
  for (const [pts, side] of rows) {
    for (const { at: p, turn } of alongside(pts, side, 72, 112, 30, Infinity)) {
      if (houses >= wantHouses) break
      if (p[0] < 60 || p[0] > W - 60 || p[1] < 60 || p[1] > H - 60) continue
      if (Math.hypot(p[0] - square[0], p[1] - square[1]) > Math.min(W, H) * 0.6) continue
      const s = 104 + r() * 30
      if (!room.free(p[0], p[1], s * 0.4)) continue
      put('ct-houses', p, s, [0, 1, 2, 5, 6, 7][Math.floor(r() * 6)], turn)
      room.take(p[0], p[1], s * 0.4)
      houses++
    }
  }

  // ---- fields, trees and a pond round about ----
  const edge = frame + 205 // half the widest field, turned: none runs under the frame or off the paper
  for (const p of scatter(size === 'large' ? 6 : 4, () => [edge + r() * (W - 2 * edge), edge + r() * (H - 2 * edge)], 320, (x, y) => room.free(x, y, 140) && Math.hypot(x - square[0], y - square[1]) > Math.min(W, H) * 0.4)) {
    put('ct-fields', p, 260 + r() * 80, Math.floor(r() * 8), Math.floor(r() * 30) - 15)
    room.take(p[0], p[1], 150)
  }
  for (const p of scatter(size === 'large' ? 70 : 40, () => [r() * W, r() * H], 46, (x, y) => room.free(x, y, 14) && x > 20 && x < W - 20 && y > 20 && y < H - 20)) {
    put(r() < 0.75 ? 'bm-tree' : 'bm-bush', p, 20 + r() * 12, Math.floor(r() * 8), Math.floor(r() * 360))
    room.take(p[0], p[1], 12)
  }

  // ---- lettering: the village's name and the square (public things only) ----
  shapes.push(label(id('title'), title, [W / 2, titleY], 44, 'title'))
  shapes.push(label(id('square'), 'Market square', signAt, 15, 'place'))

  const drawing: Drawing = {
    background: 'grass',
    grid: 'none',
    gridSize: CITY_GRID,
    shapes,
    style: 'classic',
    scene: 'city',
    look: 'parchment',
    biome: 'temperate',
    shadows: true,
    frame: true,
    seed: 1 + (seed % 99999),
    groundBase: 'grass',
    ground,
    land: [],
  }

  // ---- the pages ----
  const pages: SitePage[] = []
  const npc = (key: string, n: GeneratedNpc, parent: string): SitePage => ({
    key,
    name: n.name,
    summary: capital(personWords(n)),
    body: npcMarkdown(n),
    type: 'npc',
    parent,
    fields: npcFields(n),
  })
  const place = (key: string, p: GeneratedPlace) => {
    pages.push({ key, name: p.name, summary: p.summary, body: p.body, type: 'shop', at: at[key], fields: p.fields, tags: [p.type] })
    pages.push(npc(`${key}-keeper`, p.keeper, key))
    p.patrons.forEach((x, i) => pages.push(npc(`${key}-patron-${i}`, x, key)))
    ;(p.items ?? []).forEach((it, i) => pages.push({ key: `${key}-item-${i}`, name: it.name, summary: '', body: '', type: 'item', heldBy: key, price: it.price, parent: undefined }))
  }
  place('tavern', tavern)
  place('shop', shop)
  pages.push({ key: 'temple', name: `The temple at ${title}`, summary: `A small temple to ${god}`, body: `The village’s temple, to ${god}. Looked after by [[${priest.name}]].\n\n:::gm\n${pickOf(TEMPLE_SECRETS)}\n:::`, type: 'location', at: at.temple, tags: ['temple'] })
  pages.push(npc('priest', priest, 'temple'))
  pages.push({ key: 'elder', name: `${elder.name.split(' ')[1] ?? elder.name}’s house`, summary: `Home of ${elder.name}, the village elder`, body: `Where [[${elder.name}]], the village elder, lives and settles disputes.`, type: 'location', at: at.elder, tags: ['house'] })
  pages.push(npc('elder-npc', { ...elder, role: `village elder (once ${withA(elder.role)})` }, 'elder'))

  return {
    name: title,
    summary: `A village of about ${houses + 4} houses`,
    body: [
      `A village on the road, about ${houses + 4} houses round a market square with a well. Its map is in Atlas › Maps.`,
      `### Places\n- [[${tavern.name}]], the tavern\n- [[${shop.name}]], the ${shop.summary.toLowerCase()}\n- The temple of ${god}\n- The elder’s house: [[${elder.name}]]`,
      `:::gm\n**Trouble:** ${pickOf(VILLAGE_TROUBLE)}\n:::`,
    ].join('\n\n'),
    drawing,
    width: W,
    height: H,
    pages,
  }
}
