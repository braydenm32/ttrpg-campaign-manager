import type { Drawing, GroundStroke, Point, Shape } from '../../../mapDrawing'
import { alongside, arc, blob, face, label, line, piece, rng, rough, Room, scatter } from '../../maps/draw'
import type { ExMap } from '../../types'

/**
 * Combe, from its place pages (worlds/meridew/combe): the lake along the west, the lake front and
 * its Stair, Wax Lane climbing east to the Honey Exchange, the Queen's Skep on the hilltop with the
 * terraces of the Old Hive-Yard down its south face, and the Clover Beck running out to the lake
 * under Amberhand Bridge. No wall: Combe never needed one. 5 ft = 7 px.
 */
const W = 2400
const H = 1600

// Lake Mellen, along the western edge
const SHORE: Point[] = [[-40, -40], [372, -40], [408, 180], [384, 420], [420, 640], [398, 800], [428, 1010], [400, 1200], [452, 1330], [396, 1470], [420, 1640], [-40, 1640]]
// the Clover Beck, down off the hill and out to the lake
const BECK: Point[] = [[2440, 1180], [2100, 1212], [1760, 1236], [1420, 1286], [1100, 1300], [900, 1318], [680, 1330], [452, 1332]]
const BECK_W = 54

const HILL: Point = [1760, 560]
const SKEP: Point = [1760, 520]
const EXCHANGE: Point = [1262, 690]
const TASTERS: Point = [1392, 930]
const DRONE: Point = [640, 900]
const STAIR: Point = [448, 800]
const BRIDGE: Point = [930, 1314]

// streets
const LAKE_ROAD: Point[] = [[560, -30], [540, 220], [548, 480], [530, 800], [552, 1060], [560, 1220]]
const QUEENS_WAY: Point[] = [[548, 520], [800, 548], [1040, 600], [EXCHANGE[0] - 20, EXCHANGE[1] + 60], [1420, 660], [1580, 600], [SKEP[0] - 20, SKEP[1] + 150]]
const WAX_LANE: Point[] = [[EXCHANGE[0] - 40, EXCHANGE[1] + 70], [1040, 800], [800, 812], [STAIR[0] + 90, STAIR[1] + 4]]
const SOUTH_ROAD: Point[] = [[EXCHANGE[0] - 30, EXCHANGE[1] + 70], [1180, 980], [1020, 1180], [BRIDGE[0], BRIDGE[1] - 40], [BRIDGE[0], BRIDGE[1] + 50], [900, 1460], [930, 1640]]
const HIVE_LANE: Point[] = [[1180, 980], [TASTERS[0] - 60, TASTERS[1] + 70], [1560, 1040], [1800, 1050], [2040, 1000]]
const ROW_1: Point[] = [[820, 140], [850, 380], [800, 548]]
const ROW_2: Point[] = [[1080, 120], [1100, 400], [1040, 600]]
const ROW_3: Point[] = [[1330, 180], [1350, 440], [1420, 660]]
const EAST_TRACK: Point[] = [[SKEP[0] + 60, SKEP[1] + 150], [2040, 700], [2240, 660], [2440, 640]]

export const COMBE: ExMap = {
  key: 'combe',
  name: 'Combe',
  width: W,
  height: H,
  players: true,
  location: 'combe',
  drawing: combe,
  layers: [{ name: 'Halls' }, { name: 'Streets' }, { name: 'Secrets', hidden: true }],
  pins: [
    { page: 'old-hive-yard', at: [1760, 900], layer: 'Streets', from: '1 Blossom 1' },
    { page: 'queens-skep', at: SKEP, layer: 'Halls', from: '1 Blossom 12' },
    { page: 'tasters-hall', at: TASTERS, layer: 'Halls', from: '3 Clover 19' },
    { page: 'honey-exchange', at: EXCHANGE, layer: 'Halls', from: '9 Goldflow 33' },
    { page: 'amberhand-bridge', at: BRIDGE, layer: 'Streets', from: '9 Heather 47' },
    { page: 'wax-lane', at: [900, 806], layer: 'Streets' },
    { page: 'drone-and-thistle', at: DRONE, layer: 'Halls' },
    { page: 'lake-stair', at: STAIR, layer: 'Streets', note: 'Twenty-two steps above the water in summer.' },
    { page: 'sealed-pot', at: [TASTERS[0] + 44, TASTERS[1] - 26], label: 'Where the Sealed Pot is hidden', layer: 'Secrets', from: '3 Linden 187' },
    { page: 'lake-stair', at: [STAIR[0] - 90, STAIR[1] + 6], label: 'The thirty-first step', layer: 'Secrets', secret: true, note: 'The Stair goes on under the water. The Crown did not build that part.' },
  ],
}

function combe(): Drawing {
  const r = rng(371)
  const shapes: Shape[] = []
  const add = (s: Shape) => shapes.push(s)
  let n = 0
  const id = (p: string) => `${p}-${n++}`
  const seed = () => 1 + Math.floor(r() * 1e9)
  const room = new Room()
  const put = (key: string | undefined, asset: string, at: Point, size: number, variant = 0, turn = 0, gap = size * 0.42) => {
    add(piece(key ?? id(asset), asset, at, size, seed(), variant, turn))
    room.take(at[0], at[1], gap)
  }
  const fits = (at: Point, size: number) => room.free(at[0], at[1], size * 0.3)
  const L = (text: string, at: Point, size: number, font: 'title' | 'region' | 'place', curve?: Point[], upright = false) => add(label(id('label'), text, at, size, font, curve, upright))
  const street = (pts: Point[], width: number, smooth = true) => {
    add({ ...line(id('street'), 'street', pts, smooth), width } as Shape)
    room.takeLine(pts, width / 2 + 6)
  }
  const dry = (x: number, y: number) => x > 470 + 40 * Math.sin(y / 260)

  // ---- the ground: paving before the halls, boards on the lake front, trodden earth in the yard ----
  const ground: GroundStroke[] = []
  const paint = (g: GroundStroke['ground'], size: number, points: Point[]) => ground.push({ id: id('ground'), ground: g, size, points })
  paint('paving', 150, [[EXCHANGE[0] - 30, EXCHANGE[1] + 70], [EXCHANGE[0] + 40, EXCHANGE[1] + 70]])
  paint('paving', 110, [[SKEP[0] - 30, SKEP[1] + 150], [SKEP[0] + 40, SKEP[1] + 150]])
  paint('boards', 40, [[470, 700], [462, 800], [476, 900]])
  paint('dirt', 90, [[1500, 1010], [1760, 1030], [2000, 990]])

  // ---- Lake Mellen and the Clover Beck ----
  add({ id: 'lake', kind: 'area', terrain: 'water', points: rough(r, SHORE, 2, 0.05), smooth: true })
  const beck = rough(r, BECK, 2, 0.05)
  add({ ...line('clover-beck', 'river', beck, true), width: BECK_W } as Shape)
  room.takeLine(beck, BECK_W / 2 + 10)

  // ---- the hill: inked rings round the slope, and the terraces of the Hive-Yard down its south face ----
  for (const [rx, ry, k] of [[430, 330, 0], [320, 240, 1], [210, 160, 2]] as const) {
    const ring = blob(r, HILL[0], HILL[1] + 30 - k * 8, rx, ry, 18, 0.06)
    add(line(id('hill'), 'ink', [...ring, ring[0]], true))
  }
  for (let t = 0; t < 7; t++) {
    const y = 800 + t * 34
    const terrace = arc(1470 + t * 14, y + 10, 2060 - t * 14, y - 4, 14 + t * 2, 10)
    add(line(id('terrace'), 'fence', terrace, true))
    // a skep in every other niche
    for (const [i, p] of terrace.entries()) if (i > 0 && i < terrace.length - 1 && (i + t) % 2 === 0) put(undefined, 'bm-barrel', [p[0], p[1] - 12], 11, (i + t) % 8, 0, 6)
  }
  room.takeText(2130, 190, 420, 120)
  room.take(HILL[0], 900, 300)
  room.take(1560, 900, 140)
  room.take(1960, 900, 140)

  // ---- streets ----
  street(LAKE_ROAD, 26)
  street(QUEENS_WAY, 28)
  street(WAX_LANE, 20)
  street(SOUTH_ROAD, 24)
  street(HIVE_LANE, 16)
  street(ROW_1, 16)
  street(ROW_2, 16)
  street(ROW_3, 16)
  street(EAST_TRACK, 14)

  // ---- the halls ----
  put('queens-skep', 'bm-tower', SKEP, 230, 2, 0, 130)
  put('honey-exchange', 'ct-market', EXCHANGE, 132, 3, face(EXCHANGE, [EXCHANGE[0], EXCHANGE[1] + 70]))
  put('tasters-hall', 'ct-guildhall', TASTERS, 118, 2, face(TASTERS, [TASTERS[0] - 60, TASTERS[1] + 70]))
  put('drone-and-thistle', 'ct-manor', DRONE, 112, 4, face(DRONE, [552, 900]))
  put('amberhand-bridge', 'bm-bridge', BRIDGE, 96, 1, 90, 40)
  put(undefined, 'ct-cathedral', [700, 380], 70, 2, face([700, 380], [548, 380]))

  // ---- the lake front: the Stair, the piers, the boats ----
  put('lake-stair', 'ct-pier', [STAIR[0] - 6, STAIR[1]], 96, 1, 270, 40)
  put(undefined, 'ct-pier', [430, 1010], 70, 0, 270, 30)
  put(undefined, 'ct-pier', [408, 420], 64, 2, 270, 30)
  put(undefined, 'ct-boats', [330, 1040], 60, 3, 250)
  put(undefined, 'ct-boats', [318, 420], 56, 5, 280)
  put(undefined, 'ct-boats', [300, 620], 52, 1, 300)
  put(undefined, 'bm-rowboat', [350, 1130], 22, 2, 200, 12)

  // ---- houses in rows along the lanes: Combe is all of a piece ----
  const ends = (at: Point, turn: number, size: number): Point[] => {
    const [dx, dy] = [Math.cos((turn * Math.PI) / 180) * size * 0.34, Math.sin((turn * Math.PI) / 180) * size * 0.34]
    return [at, [at[0] + dx, at[1] + dy], [at[0] - dx, at[1] - dy]]
  }
  const houseFits = (at: Point, turn: number, size: number) => ends(at, turn, size).every(([x, y]) => room.free(x, y, 26) && dry(x - 40, y))
  const houses = (pts: Point[], side: 1 | -1, width: number, from: number, to: number, kinds: number[]) => {
    for (const { at, turn } of alongside(pts, side, width / 2 + 36, 112, from, to)) {
      const size = 124 + r() * 26
      if (!houseFits(at, turn, size)) continue
      add(piece(id('ct-houses'), 'ct-houses', at, size, seed(), kinds[Math.floor(r() * kinds.length)], turn))
      for (const [x, y] of ends(at, turn, size)) room.take(x, y, 26)
    }
  }
  const town = [0, 1, 2, 6, 7, 0, 1]
  for (const [pts, w] of [[QUEENS_WAY, 28], [WAX_LANE, 20], [SOUTH_ROAD, 24], [ROW_1, 16], [ROW_2, 16], [ROW_3, 16]] as [Point[], number][]) {
    houses(pts, 1, w, 40, pts === SOUTH_ROAD ? 520 : 900, town)
    houses(pts, -1, w, 40, pts === SOUTH_ROAD ? 520 : 900, town)
  }
  houses(LAKE_ROAD, -1, 26, 60, 1150, [3, 4, 5, 3])
  houses(HIVE_LANE, -1, 16, 180, 520, [5, 7, 2])

  // ---- outside the town: clover meadows, a few steadings, hawthorn on the east road ----
  put(undefined, 'ct-fields', [1500, 1460], 300, 2, 6)
  put(undefined, 'ct-fields', [2120, 1400], 280, 6, 352)
  put(undefined, 'ct-fields', [1180, 1480], 220, 1, 356)
  put(undefined, 'bm-signpost', [2300, 630], 16, 0, 0, 10)
  for (const p of scatter(60, () => [480 + r() * 1900, 40 + r() * 1520], 64, (x, y) => fits([x, y], 26) && dry(x - 30, y)))
    put(undefined, r() < 0.8 ? 'bm-tree' : 'bm-bush', p, 18 + r() * 10, Math.floor(r() * 8), Math.floor(r() * 360), 12)

  // ---- lettering ----
  L('Combe', [2130, 170], 50, 'title')
  L('on the east shore of Lake Mellen', [2130, 226], 15, 'place')
  L('LAKE MELLEN', [200, 800], 22, 'region', [[190, 560], [210, 1040]])
  L('THE OLD HIVE-YARD', [1760, 1090], 18, 'region')
  L("the Queen's Skep", [SKEP[0], SKEP[1] - 150], 15, 'place')
  L('the Honey Exchange', [EXCHANGE[0] + 6, EXCHANGE[1] - 84], 13, 'place')
  L("the Tasters' Hall", [TASTERS[0] + 10, TASTERS[1] - 76], 13, 'place')
  L('the Drone & Thistle', [DRONE[0] + 30, DRONE[1] + 72], 12, 'place')
  L('the Lake Stair', [STAIR[0] - 150, STAIR[1] - 50], 13, 'place')
  L('Amberhand Bridge', [BRIDGE[0] + 110, BRIDGE[1] - 44], 12, 'place')
  L('Wax Lane', [940, 786], 13, 'place', arc(820, 796, 1060, 782, -4))
  L("the Queen's Way", [920, 556], 13, 'place', arc(800, 536, 1040, 588, 4))
  L('the Clover Beck', [1700, 1262], 16, 'place', arc(1500, 1296, 1900, 1244, -4))
  L('the Honey Road, to Three Bridges', [700, 70], 14, 'place')
  L('to Skepstead', [1010, 1540], 14, 'place')
  L('to the Beeless Hill', [2230, 610], 13, 'place')
  put(undefined, 'compass-rose', [220, 1420], 120, 0, 0, 70)

  return {
    background: 'grass',
    grid: 'none',
    gridSize: 7,
    shapes,
    style: 'classic',
    scene: 'city',
    look: 'parchment',
    biome: 'temperate',
    shadows: true,
    frame: true,
    seed: 371,
    groundBase: 'grass',
    ground,
    land: [],
  }
}
