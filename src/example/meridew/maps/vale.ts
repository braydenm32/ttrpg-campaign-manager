import type { Drawing, LabelFont, Point, Shape } from '../../../mapDrawing'
import { arc, blob, label, line, piece, Room, rng, rough, scatter } from '../../maps/draw'
import type { ExMap } from '../../types'

/**
 * The Vale of Meridew, about 35 px to the mile: Lake Mellen in the middle, the Hartshorn mountains
 * and the one pass along the top, the Wax Hills to the north-east, the lime woods down the eastern
 * slope and the Heron Fens where the lake drains away south-west. The picture is the vale as it is
 * today (412 AH); its realms, roads and towns are pins with dates, so the time bar under the map
 * can wind it back through three crowns. Dates follow the pages in worlds/meridew.
 */
const W = 1600
const H = 1100

// where things are
const LAKE: Point = [790, 540]
const PASS: Point = [880, 78]
const KEEP: Point = [880, 122]
const BRIDGES: Point = [806, 328]
const COMBE: Point = [985, 520]
const BEELESS: Point = [1080, 492]
const SKEPSTEAD: Point = [1010, 726]
const LINDENHALL: Point = [1226, 384]
const HOLLOW: Point = [1396, 206]
const ABBEY: Point = [606, 468]
const WEIR: Point = [640, 778]
const MILLWARD: Point = [566, 846]
const NEW_MILLWARD: Point = [736, 850]
const STILTWICK: Point = [352, 968]

// the lake's shore, clockwise from the river's mouth: a bay at Combe, the Reedmouth at the south-west, the abbey's crag on the west
const SHORE: Point[] = [[806, 350], [858, 366], [908, 402], [940, 452], [938, 500], [956, 548], [946, 612], [910, 668], [858, 714], [796, 740], [738, 734], [700, 712], [676, 660], [652, 596], [646, 528], [660, 468], [652, 430], [690, 394], [742, 366]]

// the Meadwater: down from the pass into the lake, and out of it south-west through the fens
const UPPER_MEAD: Point[] = [[PASS[0] - 22, -10], [868, 60], [850, 130], [846, 200], [828, 262], [BRIDGES[0], 318], [800, 356]]
const LOWER_MEAD: Point[] = [[700, 716], [672, 748], [WEIR[0], WEIR[1]], [604, 818], [560, 872], [500, 918], [436, 952], [372, 1000], [300, 1046], [210, 1112]]

// roads (pins, so each appears on the time bar the year it was finished)
const HONEY_ROAD: Point[] = [[KEEP[0] + 4, KEEP[1] + 12], [890, 190], [872, 262], [BRIDGES[0] + 16, 326], [878, 372], [938, 430], [968, 480], [COMBE[0] - 4, COMBE[1] - 8]]
const PILGRIMS_WAY: Point[] = [[BRIDGES[0] - 14, 332], [730, 352], [668, 392], [628, 432], [ABBEY[0] + 6, ABBEY[1] - 10]]
const WEIR_ROAD: Point[] = [[ABBEY[0] + 8, ABBEY[1] + 14], [612, 560], [606, 650], [622, 730], [WEIR[0], WEIR[1]], [612, 806], [MILLWARD[0] + 6, MILLWARD[1] - 10]]
// after the flood it turns east at the broken Weir, to the ferry and New Millward
const WEIR_ROAD_NOW: Point[] = [[ABBEY[0] + 8, ABBEY[1] + 14], [612, 560], [606, 650], [622, 730], [652, 764], [692, 806], [NEW_MILLWARD[0] - 8, NEW_MILLWARD[1] - 12]]
// the Weir itself, wall to wall across the Lower Mead
const WEIR_WALL: Point[] = [[596, 748], [WEIR[0], WEIR[1]], [684, 808]]

// realms: the free vale (everything but the fens and the abbey's crag), which three crowns have held in turn
const FREE_VALE: Point[] = [[700, 150], [860, 104], [1100, 114], [1462, 124], [1512, 300], [1424, 520], [1236, 700], [1112, 812], [900, 864], [748, 900], [672, 846], [654, 790], [628, 742], [632, 650], [652, 580], [672, 500], [662, 410], [640, 330], [620, 262], [650, 190]]
// the League at its widest: the same, and the drained fens below the Weir
const LEAGUE_WIDE: Point[] = [...FREE_VALE.slice(0, 9), [772, 912], [700, 944], [604, 968], [508, 946], [470, 884], [520, 808], [588, 756], ...FREE_VALE.slice(12)]
// the Hive-Crown growing: the east shore, then north to the pass with the road, then all of it
const CROWN_FIRST: Point[] = [[906, 440], [1000, 416], [1100, 452], [1128, 560], [1084, 650], [960, 668], [926, 600], [940, 520]]
const CROWN_ROAD: Point[] = [[818, 110], [946, 104], [990, 240], [1120, 380], [1150, 590], [1104, 780], [968, 800], [930, 690], [946, 560], [930, 440], [862, 356], [792, 352], [770, 290], [810, 200]]
const CAIRNFOLK: Point[] = [[1160, 126], [1462, 124], [1512, 300], [1430, 440], [1280, 300], [1180, 250]]
const ABBEY_LANDS: Point[] = [[548, 418], [646, 406], [660, 500], [640, 566], [568, 548], [538, 482]]
// the fens: wide, then drained to the alder islands round Stiltwick while the Weir stood, then wide again (and Millward with them)
const FENS: Point[] = [[430, 780], [560, 760], [600, 800], [560, 900], [640, 990], [520, 1082], [250, 1086], [196, 980], [262, 860]]
const FENS_DRAINED: Point[] = [[268, 900], [400, 878], [466, 950], [432, 1052], [282, 1072], [228, 990]]
const FENS_NOW: Point[] = [[412, 770], [560, 748], [634, 794], [664, 870], [700, 940], [640, 1000], [520, 1082], [250, 1086], [196, 980], [262, 860]]

const AMBER = '#e0a030'
const BLUE = '#4f86c6'
const GREEN = '#5aa469'
const TEAL = '#3f9c9c'

export const VALE: ExMap = {
  key: 'vale',
  name: 'The Vale of Meridew',
  width: W,
  height: H,
  players: true,
  location: 'vale',
  drawing: vale,
  layers: [{ name: 'Realms' }, { name: 'Roads and rivers' }, { name: 'Towns' }, { name: 'Ruins' }, { name: 'Wild places' }, { name: 'Secrets', hidden: true }],
  pins: [
    // ---- realms: the whole shape is the pin ----
    { page: 'heronfolk', at: [380, 900], label: 'The Heronfolk', realm: { points: FENS, colour: TEAL }, layer: 'Realms', then: [{ from: '30 Heather 209', points: FENS_DRAINED }, { from: '18 Firstwing 262', points: FENS_NOW }] },
    { page: 'cairnfolk', at: [1380, 240], realm: { points: CAIRNFOLK, colour: '#9a8f80' }, layer: 'Realms', until: '2 Linden 121' },
    { page: 'hive-crown', at: [1010, 540], realm: { points: CROWN_FIRST, colour: AMBER }, layer: 'Realms', from: '1 Blossom 1', until: '4 Linden 187', then: [{ from: '20 Capping 71', points: CROWN_ROAD }, { from: '2 Linden 121', points: FREE_VALE }] },
    { page: 'stilled-tongue', at: [600, 480], label: 'The Order', realm: { points: ABBEY_LANDS, colour: '#b9a7e0' }, layer: 'Realms', from: '1 Firstwing 140' },
    { page: 'league-of-weirs', at: [1000, 300], label: 'The League', realm: { points: FREE_VALE, colour: BLUE }, layer: 'Realms', from: '19 Capping 187', until: '8 Capping 334', then: [{ from: '30 Heather 209', points: LEAGUE_WIDE }, { from: '18 Firstwing 262', points: FREE_VALE }] },
    { page: 'moot', at: [1000, 300], label: 'The Free Towns', realm: { points: FREE_VALE, colour: GREEN }, layer: 'Realms', from: '9 Capping 334' },
    // ---- roads and the river: click anywhere along one ----
    { page: 'meadwater', at: [848, 200], line: { kind: 'river', points: UPPER_MEAD }, layer: 'Roads and rivers' },
    { page: 'honey-road', at: [890, 190], line: { kind: 'road', points: HONEY_ROAD }, layer: 'Roads and rivers', from: '20 Capping 71' },
    { page: 'pilgrims-way', at: [668, 392], line: { kind: 'trail', points: PILGRIMS_WAY }, layer: 'Roads and rivers', from: '3 Blossom 141' },
    { page: 'weir-road', at: [606, 650], line: { kind: 'road', points: WEIR_ROAD }, layer: 'Roads and rivers', from: '30 Heather 209', then: [{ from: '2 Clover 263', points: WEIR_ROAD_NOW }] },
    { page: 'great-weir', at: WEIR, label: 'The Great Weir', line: { kind: 'wall', points: WEIR_WALL }, layer: 'Roads and rivers', from: '30 Heather 209', until: '17 Firstwing 262' },
    // ---- towns, each from the day it was founded ----
    { page: 'combe', at: COMBE, map: 'combe', layer: 'Towns', from: '1 Blossom 1', note: 'Click through to the town’s own map.' },
    { page: 'skepstead', at: SKEPSTEAD, layer: 'Towns', from: '12 Clover 30' },
    { page: 'lindenhall', at: LINDENHALL, layer: 'Towns', from: '5 Linden 88' },
    { page: 'saint-orlas-abbey', at: ABBEY, layer: 'Towns', from: '1 Firstwing 140' },
    { page: 'three-bridges', at: BRIDGES, layer: 'Towns', from: '19 Capping 187' },
    { page: 'toll-keep', at: KEEP, layer: 'Towns', from: '2 Blossom 190' },
    { page: 'drowned-millward', at: MILLWARD, label: 'Millward', layer: 'Towns', from: '14 Firstwing 205', until: '17 Firstwing 262' },
    { page: 'new-millward', at: NEW_MILLWARD, layer: 'Towns', from: '2 Clover 263' },
    { page: 'stiltwick', at: STILTWICK, piece: 'stiltwick', layer: 'Towns' },
    { page: 'cairn-hollow', at: HOLLOW, layer: 'Towns', until: '2 Linden 121' },
    // ---- what is left of things ----
    { page: 'cairn-hollow', at: HOLLOW, label: 'Cairn Hollow (burned)', layer: 'Ruins', from: '3 Linden 121' },
    { page: 'drowned-millward', at: MILLWARD, layer: 'Ruins', from: '18 Firstwing 262' },
    { page: 'great-weir', at: [WEIR[0] + 4, WEIR[1] - 4], label: 'The broken Weir', layer: 'Ruins', from: '18 Firstwing 262' },
    // ---- wild places ----
    { page: 'lake-mellen', at: [LAKE[0] + 30, LAKE[1] + 70], layer: 'Wild places' },
    { page: 'hartsgap', at: PASS, layer: 'Wild places' },
    { page: 'beeless-hill', at: BEELESS, piece: 'beeless-hill', layer: 'Wild places' },
    { page: 'wax-hills', at: [1310, 300], layer: 'Wild places' },
    { page: 'heron-fens', at: [588, 1036], layer: 'Wild places' },
    // ---- secrets: Private pins on a layer that starts hidden ----
    { page: 'aunt-reed', at: [BEELESS[0] + 4, BEELESS[1] - 16], label: 'Aunt Reed’s grave', layer: 'Secrets', note: 'Under the hawthorn. The bees will not cross it.' },
    { page: 'maelis-the-last', at: [430, 900], label: 'Where Maelis is buried', layer: 'Secrets', secret: true, from: '12 Heather 228', note: 'An alder island off the Reed Stair, with a skep on the mound.' },
    { page: 'loan-of-the-swarm', at: [STILTWICK[0] + 22, STILTWICK[1] - 16], label: 'The Eye, where the swarm was lent', layer: 'Secrets', from: '21 Swarmtide 371' },
    { page: 'old-mereth', at: [LAKE[0] - 30, LAKE[1] + 10], label: 'The deep middle', layer: 'Secrets', secret: true, note: 'No line has found the bottom here. Whatever rings the Bell is under this.' },
  ],
}

function vale(): Drawing {
  const r = rng(412)
  const R = (a: number, b: number) => a + r() * (b - a)
  const shapes: Shape[] = []
  const add = (s: Shape) => shapes.push(s)
  let n = 0
  const id = (p: string) => `${p}-${n++}`
  const room = new Room()
  const P = (name: string, asset: string, at: Point, size: number, variant = 0, roomR = size * 0.6) => {
    add(piece(name, asset, at, size, 1 + Math.floor(r() * 1e9), variant))
    room.take(at[0], at[1] - size * 0.3, roomR)
  }
  const many = (asset: string, at: Point, size: number, variant = Math.floor(r() * 8)) => add(piece(id(asset), asset, at, Math.round(size * 10) / 10, 1 + Math.floor(r() * 1e9), variant, undefined, r() < 0.4))
  const labels: Shape[] = []
  const L = (text: string, at: Point, size: number, font: LabelFont, curve?: Point[], upright = false) => {
    labels.push(label(id('label'), text, at, size, font, curve, upright))
    if (!curve) room.takeText(at[0], at[1], text.length * size * (font === 'region' ? 0.95 : 0.48), size * 1.1)
    else curve.forEach(([x, y]) => room.take(x, y, size * 0.8))
  }

  // ---- Lake Mellen, long north to south, and the meres of the fens ----
  add({ id: 'lake-mellen', kind: 'area', terrain: 'water', points: rough(r, [...SHORE, SHORE[0]], 1, 0.08).slice(0, -1), smooth: true })
  room.take(LAKE[0], LAKE[1], 150)
  for (const dy of [-120, 120]) room.take(LAKE[0], LAKE[1] + dy, 120)
  const MERES: [number, number, number, number, number][] = [[352, 1012, 30, 16, 0.2], [470, 968, 26, 13, -0.3], [300, 928, 22, 12, 0.1], [520, 1030, 34, 15, 0], [566, 880, 24, 13, 0.4], [420, 880, 18, 10, 0]]
  for (const [x, y, rx, ry, a] of MERES) {
    add({ id: id('mere'), kind: 'area', terrain: 'water', points: blob(r, x, y, rx, ry, 12, a), smooth: true })
    room.take(x, y, Math.max(rx, ry) + 4)
  }

  // ---- the Meadwater, and the becks that feed the lake ----
  const upper = rough(r, UPPER_MEAD, 2, 0.12)
  const lower = rough(r, LOWER_MEAD, 2, 0.14)
  add(line('upper-mead', 'river', upper))
  add(line('lower-mead', 'river', lower))
  const beck: Point[] = [[1150, 470], [1080, 520], [1030, 548], [COMBE[0] - 6, 560], [940, 566]]
  add(line('clover-beck', 'river', rough(r, beck, 2, 0.16)))
  const linden: Point[] = [[1300, 300], [1210, 330], [1120, 352], [1020, 380], [936, 420]]
  add(line('linden-water', 'river', rough(r, linden, 2, 0.16)))
  for (const l of [upper, lower, beck, linden]) room.takeLine(l, 9)

  // ---- lanes that have always been there (the dated roads are pins) ----
  add(line('clover-way', 'path', rough(r, [[COMBE[0], COMBE[1] + 18], [1000, 610], [SKEPSTEAD[0] - 2, SKEPSTEAD[1] - 18]], 2, 0.1)))
  add(line('linden-lane', 'path', rough(r, [[COMBE[0] + 14, COMBE[1] - 10], [1070, 440], [1150, 404], [LINDENHALL[0] - 14, LINDENHALL[1] + 4]], 2, 0.1)))
  add(line('hollow-track', 'path', rough(r, [[LINDENHALL[0] + 10, LINDENHALL[1] - 14], [1290, 300], [1350, 246], [HOLLOW[0] - 8, HOLLOW[1] + 12]], 2, 0.12)))
  for (const l of [HONEY_ROAD, PILGRIMS_WAY, WEIR_ROAD_NOW]) room.takeLine(l, 10)

  // ---- the broken Weir: a stump on each bank ----
  add(line('weir-west', 'wall', [WEIR_WALL[0], [620, 764]]))
  add(line('weir-east', 'wall', [[660, 792], WEIR_WALL[2]]))
  room.take(WEIR[0], WEIR[1], 34)

  // ---- places ----
  P('toll-keep', 'castle', KEEP, 30, 3, 22)
  P('three-bridges', 'town', BRIDGES, 34, 1, 26)
  P('combe', 'town', COMBE, 36, 4, 28)
  P('beeless-hill', 'hill', BEELESS, 26, 2, 20)
  P('abbey', 'temple', ABBEY, 26, 2, 20)
  many('hill', [ABBEY[0] - 22, ABBEY[1] + 6], 18)
  P('skepstead', 'village', SKEPSTEAD, 18, 2, 16)
  P('lindenhall', 'village', LINDENHALL, 18, 5, 16)
  P('new-millward', 'town', NEW_MILLWARD, 28, 6, 22)
  many('hill', [NEW_MILLWARD[0] + 26, NEW_MILLWARD[1] + 6], 16)
  P('drowned-millward', 'ruins', MILLWARD, 20, 3, 16)
  P('cairn-hollow', 'ruins', HOLLOW, 20, 5, 16)
  P('stiltwick', 'village', STILTWICK, 16, 6, 14)

  // ---- lettering (before the scatter, so the scatter leaves it room) ----
  L('The Vale of Meridew', [1330, 1004], 22, 'title')
  L('as it stands in the year 412', [1330, 1034], 13, 'place')
  L('Combe', [COMBE[0] + 6, COMBE[1] + 20], 18, 'place', undefined, true)
  L('Three Bridges', [BRIDGES[0] - 74, BRIDGES[1] - 22], 16, 'place', undefined, true)
  L('New Millward', [NEW_MILLWARD[0] + 22, NEW_MILLWARD[1] + 24], 14, 'place', undefined, true)
  L('the Toll Keep', [KEEP[0] + 66, KEEP[1] - 4], 13, 'place', undefined, true)
  L('Skepstead', [SKEPSTEAD[0] + 4, SKEPSTEAD[1] + 16], 13, 'place', undefined, true)
  L('Lindenhall', [LINDENHALL[0] + 6, LINDENHALL[1] + 16], 13, 'place', undefined, true)
  L('Stiltwick', [STILTWICK[0] - 2, STILTWICK[1] + 15], 13, 'place', undefined, true)
  L("Saint Orla's Abbey", [ABBEY[0] - 78, ABBEY[1] - 28], 13, 'place')
  L('Drowned Millward', [MILLWARD[0] - 76, MILLWARD[1] - 4], 12, 'place')
  L('the broken Weir', [WEIR[0] - 82, WEIR[1] - 34], 12, 'place')
  L('Cairn Hollow', [HOLLOW[0] + 6, HOLLOW[1] + 18], 12, 'place')
  L('the Beeless Hill', [BEELESS[0] + 62, BEELESS[1] - 6], 12, 'place')
  L('Hartsgap', [PASS[0] + 58, PASS[1] - 28], 14, 'place')
  L('Lake Mellen', [LAKE[0] + 14, LAKE[1] - 104], 24, 'place', arc(LAKE[0] - 70, LAKE[1] - 96, LAKE[0] + 100, LAKE[1] - 108, -6))
  L('the Meadwater', [806, 196], 13, 'place', [[816, 150], [808, 200], [790, 250]])
  L('the Lower Mead', [470, 910], 12, 'place', [[520, 882], [466, 916], [412, 946]])
  L('THE HARTSHORNS', [520, 96], 22, 'region', arc(300, 104, 740, 96, -8))
  L('THE WAX HILLS', [1330, 330], 18, 'region', arc(1200, 340, 1470, 330, -8))
  L('THE HERON FENS', [330, 836], 20, 'region', arc(190, 850, 480, 822, -8))
  L('the lime woods', [1290, 520], 15, 'place')
  L('the clover meadows', [1130, 660], 14, 'place')
  L('the Wethers', [1500, 700], 15, 'place')
  L('the Sedge Downs', [300, 560], 15, 'place')
  L('the Reedmouth', [748, 742], 11, 'place')

  // ---- map furniture ----
  P('cartouche', 'cartouche', [1330, 1012], 330, 1, 0)
  room.take(1330, 1012, 165)
  P('compass', 'compass-rose', [130, 250], 110, 1, 0)
  room.take(130, 250, 62)
  P('scale', 'scale-bar', [880, 1046], 280, 1, 0)
  room.takeText(880, 1036, 300, 56)

  // ---- the Hartshorns along the top, with the one gap ----
  const gap = (x: number) => Math.abs(x - PASS[0]) < 34
  for (const [x, y] of scatter(150, () => [R(0, W), R(34, 160)], 24, (x, y) => room.free(x, y, 9) && !gap(x) && y < 120 + 36 * Math.sin(x / 210) ** 2 - (x > 1150 ? 30 : 0)))
    many('mountain', [x, y], R(34, 54))
  for (const [x, y] of scatter(70, () => [R(0, W), R(150, 230)], 26, (x, y) => room.free(x, y, 9) && !gap(x) && Math.abs(x - 850) > 70 && y < 200 + 24 * Math.sin(x / 170)))
    many(r() < 0.5 ? 'hill' : 'mountain-small', [x, y], R(14, 20))
  for (const [x, y] of scatter(60, () => [R(40, 760), R(170, 260)], 11, (x, y) => room.free(x, y, 5))) many('pine', [x, y], R(10, 14))

  // ---- the Wax Hills, bare, and the Wethers down the east edge ----
  for (const [x, y] of scatter(60, () => [R(1180, 1560), R(180, 440)], 28, (x, y) => room.free(x, y, 10) && y < 470 - (1560 - x) * 0.25)) many(r() < 0.7 ? 'hill' : 'mountain-small', [x, y], R(16, 24))
  for (const [x, y] of scatter(34, () => [R(1440, 1590), R(430, 900)], 26, (x, y) => room.free(x, y, 10))) many('downs', [x, y], R(14, 19))
  for (const [x, y] of scatter(26, () => [R(30, 520), R(300, 720)], 34, (x, y) => room.free(x, y, 12) && x < 560 - Math.abs(y - 520) * 0.2)) many('downs', [x, y], R(14, 19))

  // ---- the lime woods down the eastern slope ----
  const woods = (x: number, y: number) => x > 1130 && x < 1440 && y > 400 && y < 640 && Math.hypot((x - 1290) / 170, (y - 520) / 130) < 1
  for (const [x, y] of scatter(170, () => [R(1120, 1450), R(390, 650)], 12, (x, y) => woods(x, y) && room.free(x, y, 5))) many('tree', [x, y], R(11, 15))
  for (const [x, y] of scatter(26, () => [R(1140, 1300), R(330, 420)], 13, (x, y) => room.free(x, y, 6))) many('tree', [x, y], R(10, 13))

  // ---- farms and meadows round the lake ----
  for (const [x, y] of scatter(9, () => [R(860, 1200), R(400, 830)], 60, (x, y) => room.free(x, y, 16) && !woods(x, y))) many('village', [x, y], R(10, 13))
  for (const [x, y] of scatter(90, () => [R(880, 1240), R(580, 860)], 15, (x, y) => room.free(x, y, 6) && !woods(x, y))) many('grass', [x, y], R(7, 10))
  for (const [x, y] of scatter(26, () => [R(660, 1000), R(230, 330)], 20, (x, y) => room.free(x, y, 7))) many('grass', [x, y], R(7, 10))
  for (const [x, y] of scatter(20, () => [R(880, 1200), R(600, 860)], 44, (x, y) => room.free(x, y, 10) && !woods(x, y))) many('tree', [x, y], R(10, 13))

  // ---- the Heron Fens: reed, alder and black water ----
  const fen = (x: number, y: number) => y > 760 + Math.max(0, x - 560) * 1.1 && x < 700 && y > 1180 - x * 1.6
  for (const [x, y] of scatter(190, () => [R(150, 700), R(760, 1090)], 15, (x, y) => fen(x, y) && room.free(x, y, 6))) many('marsh', [x, y], R(12, 18))
  for (const [x, y] of scatter(22, () => [R(180, 660), R(780, 1080)], 40, (x, y) => fen(x, y) && room.free(x, y, 8))) many('tree', [x, y], R(9, 12))
  for (const [x, y] of scatter(8, () => [R(60, 1500), R(240, 980)], 200, (x, y) => room.free(x, y, 36))) many('cloud', [x, y], R(60, 84), 4)

  shapes.push(...labels)
  return {
    background: 'parchment',
    grid: 'none',
    gridSize: 70,
    shapes,
    style: 'classic',
    scene: 'world',
    look: 'colour',
    biome: 'temperate',
    shadows: true,
    frame: true,
    seed: 412,
    land: [],
  }
}
