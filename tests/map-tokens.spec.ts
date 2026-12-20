import { expect, open, setView, test, type Page, mapTool } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import type { Combatant, Entity, MapFog, Pin, WorldMap } from '../src/db'
import { hexMiddle, toPoint } from '../src/hexGrid'
import { drawnWidth, tokenSize } from '../src/mapSquares'
import {
  ALLY_COLOUR,
  cleanToken,
  colourFor,
  dragWords,
  drawnTimes,
  fanOut,
  fanRadius,
  feetOf,
  feetThisTurn,
  feetTowardSpeed,
  FOE_COLOUR,
  fighterOf,
  followDrag,
  HEALTH_WORDS,
  healthOf,
  hpIn,
  hpOf,
  initials,
  liveHealth,
  NO_TALLY,
  partyMiddle,
  partyTokensOf,
  nameOnMap,
  newToken,
  numbered,
  PC_COLOURS,
  playersName,
  resizedSpot,
  ringOf,
  sideOf,
  sizeFromPage,
  speedOf,
  spotsAround,
  spotsOf,
  tokenFor,
  tokenForPlayers,
  tokenGround,
  tokensFirst,
  tokenSpot,
  unfanned,
  tokensOf,
  tallyMove,
  turnKey,
  untallyMove,
  viaOf,
  type TokenPlace,
} from '../src/mapTokens.ts'

/**
 * Tokens on maps (src/mapTokens.ts, the layer in src/mapTokens.tsx, the GM's panel in
 * src/mapTokensPanel.tsx), on a laptop.
 *
 * Without a browser: the name players see on a token follows the turn order's rule (a page they
 * can't see is "Enemy N" or "Ally N", never its name), a ring is only ever a plain colour, a token
 * stands for its own combatant (or a page only one combatant has), a new token starts hidden unless
 * it is a player character, and only a token marked for players and outside the fog is theirs. Sizes
 * (Large and Gargantuan on a corner where four squares meet, Huge on a square's middle, only drawn bigger on hexes or
 * no squares), hexes (a token in the middle of its hex, about 0.6 of a hex across), tokens on one spot
 * fanned out by id and kept inside their square or hex (on a map with neither, a drop takes the fan's
 * offset off again), the party put down spaced by its widest token, a drag's path (every step to the next square counts once, going back takes one
 * off), what the chip by it says (and in a token's own turn, the turn's moves added up: Undo, a stopped
 * move, a new turn), a token's speed and size read from its page, the four health words, and where one
 * party marker goes for the party's tokens.
 *
 * In the app: the GM puts down a player character, a GM-only page (it goes down hidden, as
 * "Enemy 1") and quick tokens; players (what Show this map (live) sends, the table screen, the GM's view as
 * a player) get the character and, once revealed, "Enemy 1" with no page id, and never a hidden
 * token or one under the fog. The key and the printed map leave tokens out, numbered or not (the one
 * web page is checked by one-file.spec.ts). Combatants that stood on a map the old way
 * (Combatant.spot) become tokens once, when the GM opens the map. The party's marker becomes their own
 * tokens and back (“One marker” | “Their own tokens”), each with one Undo. Each test makes its own map and
 * deletes it afterwards (straight in the database).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

// ---------- without a browser ----------

const page = (id: string, name: string, visibility: 'gm' | 'players', type = 'npc', more: Partial<Entity> = {}) => ({ id, name, visibility, type, worldId: 'w', ...more }) as unknown as Entity
const labels = (...names: string[]) => names.map((label) => ({ label }))

test('the name players see on a token: a page they can’t see is “Enemy N” or “Ally N”, never its name', () => {
  const wren = page('wren', 'Wren', 'players', 'pc')
  const secretPc = page('ash', 'Ash', 'gm', 'pc')
  const duke = page('duke', 'The Pale Duke', 'gm')
  const ord = page('ord', 'Captain Ord', 'players')
  // A player character players can see: by its name.
  expect(playersName({ side: 'pc', name: 'Wren the Bold', page: wren }, [])).toBe('Wren')
  // One players can't see, claimed or not: on the party's side, unnamed (the pin reaches a stranger with
  // the public link; a claimed one is named on the members' live link instead, by pinsForPlayers).
  expect(playersName({ side: 'pc', name: 'Ash', page: secretPc }, [])).toBe('Ally 1')
  expect(playersName({ side: 'pc', name: 'Ash', page: secretPc, claimed: true } as Parameters<typeof playersName>[0], [])).toBe('Ally 1')
  // A page players can't see, on either side: numbered after the tokens the map already has.
  expect(playersName({ side: 'foe', name: 'The Pale Duke', page: duke }, labels('Enemy 1', 'Enemy 3', 'Ally 2'))).toBe('Enemy 2')
  expect(playersName({ side: 'ally', name: 'The Pale Duke', page: duke }, labels('Enemy 1'))).toBe('Ally 1')
  // A combatant whose page can't be found (a template, gone, or not read yet) is never named either.
  expect(playersName({ side: 'foe', name: 'The Pale Duke', entityId: 'duke' }, [])).toBe('Enemy 1')
  expect(playersName({ side: 'pc', name: 'Ash', entityId: 'ash' }, [])).toBe('Ally 1')
  // (a template is never one players see, whatever it says)
  expect(playersName({ side: 'foe', name: 'Orc', page: page('t', 'Orc', 'players', 'npc', { template: true }) }, [])).toBe('Enemy 1')
  // A page players can see, or a name typed in: as it is, unless the Lectern hides names (never a character's).
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: ord }, [])).toBe('Captain Ord')
  expect(playersName({ side: 'foe', name: ' Bandit ' }, [])).toBe('Bandit')
  expect(playersName({ side: 'foe', name: 'Bandit', hideNames: true }, labels('Enemy 1'))).toBe('Enemy 2')
  expect(playersName({ side: 'ally', name: 'Captain Ord', page: ord, hideNames: true }, [])).toBe('Ally 1')
  expect(playersName({ side: 'pc', name: 'Wren', page: wren, hideNames: true }, [])).toBe('Wren')
  // The campaign rule (src/campaignRule.ts): a page of a campaign is named only when no player is held back from it.
  const one = [{ id: 'c1', visibility: 'players' as const }]
  const two = [...one, { id: 'c2', visibility: 'players' as const }]
  const hidden = [{ id: 'c1', visibility: 'gm' as const }]
  const inC1 = page('ord1', 'Captain Ord', 'players', 'npc', { campaignId: 'c1' })
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: inC1, campaigns: one }, [])).toBe('Captain Ord')
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: inC1, campaigns: two }, [])).toBe('Enemy 1')
  expect(playersName({ side: 'ally', name: 'Captain Ord', page: inC1, campaigns: hidden }, [])).toBe('Ally 1')
  // (one of a campaign that is gone, or of none, is the shared world's; campaigns not read: never named)
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: page('o', 'Captain Ord', 'players', 'npc', { campaignId: 'gone' }), campaigns: two }, [])).toBe('Captain Ord')
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: ord, campaigns: two }, [])).toBe('Captain Ord')
  expect(playersName({ side: 'foe', name: 'Captain Ord', page: inC1 }, [])).toBe('Enemy 1')
  // A player character always goes, whatever its campaign.
  expect(playersName({ side: 'pc', name: 'Wren', page: page('w2', 'Wren', 'players', 'pc', { campaignId: 'c1' }), campaigns: two }, [])).toBe('Wren')
  // Only "Enemy" and a whole number is a number taken.
  expect(numbered('Enemy', labels('Enemy', 'Enemy 1x', 'enemy 1', 'Ally 1'))).toBe('Enemy 1')
  expect(initials('Enemy 12')).toBe('E12')
  expect(initials('Black Pudding')).toBe('BP')
  // Under a token on the map: a player character by their first name, never "Ally" for "Ally 2".
  expect(nameOnMap({ side: 'pc', name: 'Borrin Halt' })).toBe('Borrin')
  expect(nameOnMap({ side: 'pc', name: 'Ally 2' })).toBe('Ally 2')
  expect(nameOnMap({ side: 'pc', name: 'Wren' })).toBe('Wren')
  expect(nameOnMap({ side: 'pc', name: 'Al Halt' })).toBe('Al Halt')
  expect(nameOnMap({ side: 'foe', name: 'Black Pudding' })).toBe('Black Pudding')
  expect(nameOnMap({ side: 'ally', name: 'Ally 1' })).toBe('Ally 1')
  // A map with more pins than a live message carries never loses a token.
  const many = [{ t: false, n: 1 }, { t: true, n: 2 }, { t: false, n: 3 }, { t: true, n: 4 }]
  expect(tokensFirst(many, (p) => p.t).map((p) => p.n)).toEqual([2, 4, 1, 3])
})

test('a token’s ring is only ever a plain colour, its side one of three, and each character gets its own colour', () => {
  expect(ringOf('pc', '#ABCDEF')).toBe('#abcdef')
  expect(ringOf('foe', 'red;background:url(x)')).toBe(FOE_COLOUR)
  expect(ringOf('ally', undefined)).toBe(ALLY_COLOUR)
  expect(ringOf('<b>', '#12345')).toBe(FOE_COLOUR)
  expect(ringOf('pc', 42)).toBe(PC_COLOURS[0])
  expect([sideOf('pc'), sideOf('ally'), sideOf('foe'), sideOf('boss'), sideOf(undefined)]).toEqual(['pc', 'ally', 'foe', 'foe', 'foe'])
  const pcs = [
    { token: { side: 'pc' as const }, color: PC_COLOURS[0].toUpperCase() },
    { token: { side: 'pc' as const }, color: PC_COLOURS[2] },
    { token: { side: 'foe' as const }, color: PC_COLOURS[1] },
  ]
  expect(colourFor('pc', pcs)).toBe(PC_COLOURS[1])
  expect(colourFor('foe', pcs)).toBe(FOE_COLOUR)
  expect(colourFor('ally', pcs)).toBe(ALLY_COLOUR)
})

test('a token stands for its own combatant, or for a page only one combatant has', () => {
  const fighters = [
    { id: 'c1', name: 'Orc', entityId: 'orc', side: 'foe' },
    { id: 'c2', name: 'Orc', entityId: 'orc', side: 'foe' },
    { id: 'c3', name: 'The Pale Duke', entityId: 'duke', side: 'foe' },
  ] as unknown as Combatant[]
  const t = (entityId: string | undefined, fighter?: string) => ({ entityId, token: { side: 'foe' as const, ...(fighter ? { fighter } : {}) } })
  expect(fighterOf(t('orc'), fighters)).toBeUndefined()
  expect(fighterOf(t('orc', 'c2'), fighters)?.id).toBe('c2')
  expect(fighterOf(t('duke'), fighters)?.id).toBe('c3')
  expect(fighterOf(t(undefined, 'gone'), fighters)).toBeUndefined()
  const own = t('orc', 'c1')
  const duke = t('duke')
  expect(tokenFor(fighters[0], [duke, own], fighters)).toBe(own)
  expect(tokenFor(fighters[2], [own, duke], fighters)).toBe(duke)
  expect(tokenFor(fighters[1], [own, duke], fighters)).toBeUndefined()
  // Only point pins with a spot are tokens.
  expect(tokensOf([{ token: { side: 'foe' }, kind: 'point', position: [1, 1] }, { token: { side: 'foe' }, kind: 'region' }, { kind: 'point', position: [1, 1] }] as Pin[])).toHaveLength(1)
})

test('a new token: in the middle of its square, hidden unless it is a player character, and with nothing on it players may not have', () => {
  const cx: TokenPlace = {
    map: { id: 'm', worldId: 'w', width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } },
    onMap: [],
    fighters: [],
    campaigns: [],
    hideNames: false,
    startHidden: true,
  }
  const duke = newToken(cx, [100, 100], { side: 'foe', name: 'The Pale Duke', page: page('duke', 'The Pale Duke', 'gm'), fighter: 'c3' })
  expect(duke).toMatchObject({ mapId: 'm', kind: 'point', label: 'Enemy 1', position: [105, 105], color: FOE_COLOUR, visibility: 'gm', entityId: 'duke', token: { side: 'foe', fighter: 'c3' } })
  expect(JSON.stringify(duke)).not.toContain('Pale Duke')
  const wren = newToken(cx, [600, 30], { side: 'pc', name: 'Wren', page: page('wren', 'Wren', 'players', 'pc') })
  expect(wren).toMatchObject({ label: 'Wren', position: [595, 35], color: PC_COLOURS[0], visibility: 'players' })
  // Who may move it is never kept on the pin (it reaches a stranger with the public link too): only its side.
  expect(wren.token).toEqual({ side: 'pc' })
  // A name typed in, with "start hidden" off on this device; a combatant players saw on the map already (the old way) stays in view.
  expect(newToken({ ...cx, startHidden: false }, [10, 10], { side: 'ally', name: 'Mule' })).toMatchObject({ label: 'Mule', visibility: 'players', color: ALLY_COLOUR, token: { side: 'ally' } })
  expect(newToken({ ...cx, started: true }, [10, 10], { side: 'foe', name: 'Goblin', fighter: 'c9' }).visibility).toBe('players')
  expect(newToken({ ...cx, started: true }, [10, 10], { side: 'foe', name: 'Goblin' }).visibility).toBe('gm')
})

test('players get a token only when it is marked for them, not theirs alone, and outside the fog', () => {
  const fog = { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } as unknown as MapFog
  const at = (position: [number, number], more: Partial<Pin> = {}) => ({ visibility: 'players' as const, position, ...more })
  expect(tokenForPlayers(at([300, 100]), fog)).toBe(true)
  expect(tokenForPlayers(at([300, 600]), fog)).toBe(false)
  expect(tokenForPlayers(at([300, 100], { visibility: 'gm' }), fog)).toBe(false)
  expect(tokenForPlayers(at([300, 100], { secretForYou: true }), fog)).toBe(false)
  expect(tokenForPlayers(at([300, 600]), { ...fog, on: false })).toBe(true)
})

type Point = [number, number]

test('sizes: Large and Gargantuan stand on a corner where four squares meet, Huge on a square’s middle; on hexes or no squares only drawn bigger', () => {
  const squares = { width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } }
  // Picture (300, 300) is in the square whose middle is (315, 315), nearest the corner (280, 280).
  expect(tokenSpot(squares, [400, 300])).toEqual([385, 315])
  expect(tokenSpot(squares, [400, 300], 'large')).toEqual([420, 280])
  expect(tokenSpot(squares, [400, 300], 'huge')).toEqual([385, 315])
  expect(tokenSpot(squares, [400, 300], 'gargantuan')).toEqual([420, 280])
  // (anything else is one square)
  expect(tokenSpot(squares, [400, 300], 'vast')).toEqual([385, 315])
  // A token made bigger keeps the square at its top left: Normal → Large → Normal comes back to the same square.
  expect(resizedSpot(squares, [385, 315], undefined, 'large')).toEqual([350, 350])
  expect(resizedSpot(squares, [350, 350], 'large', undefined)).toEqual([385, 315])
  expect(resizedSpot(squares, [385, 315], undefined, 'huge')).toEqual([315, 385])
  expect(resizedSpot(squares, [315, 385], 'huge', 'large')).toEqual([350, 350])
  // (a Gargantuan one covers four by four: its top left square stays where it was, both ways)
  expect(resizedSpot(squares, [385, 315], undefined, 'gargantuan')).toEqual([280, 420])
  expect(resizedSpot(squares, [280, 420], 'gargantuan', undefined)).toEqual([385, 315])
  // Drawn 2, 3 and 4 squares across; 1.5, 2 and 2.5 times on a map with hexes or no squares.
  expect([drawnTimes(undefined, true), drawnTimes('large', true), drawnTimes('huge', true), drawnTimes('gargantuan', true), drawnTimes('vast', true)]).toEqual([1, 2, 3, 4, 1])
  expect([drawnTimes('large', false), drawnTimes('huge', false), drawnTimes('gargantuan', false)]).toEqual([1.5, 2, 2.5])
  // Kept on a token only when it's one of the words.
  expect(cleanToken({ side: 'foe', size: 'huge' })).toEqual({ side: 'foe', size: 'huge' })
  expect(cleanToken({ side: 'foe', size: 'gargantuan' })).toEqual({ side: 'foe', size: 'gargantuan' })
  expect(cleanToken({ side: 'foe', size: 'colossal' } as unknown as Pin['token'])).toEqual({ side: 'foe' })
  // A page whose "Size" says Large, Huge or Gargantuan starts that size (anything else is one square).
  expect(sizeFromPage({ fields: [{ key: 'Size', value: 'Large' }] })).toBe('large')
  expect(sizeFromPage({ fields: [{ key: ' size ', value: 'huge (15 ft)', gm: true }] })).toBe('huge')
  expect(sizeFromPage({ fields: [{ key: 'Size', value: 'Gargantuan dragon' }] })).toBe('gargantuan')
  for (const value of ['Colossal', 'Medium', 'Largeish', '']) expect(sizeFromPage({ fields: [{ key: 'Size', value }] }), value).toBeUndefined()
  const cx: TokenPlace = { map: { id: 'm', worldId: 'w', ...squares }, onMap: [], fighters: [], campaigns: [], hideNames: false, startHidden: true }
  const ogre = newToken(cx, [400, 300], { side: 'foe', name: 'Ogre', page: page('ogre', 'Ogre', 'gm', 'npc', { fields: [{ key: 'Size', value: 'Large' }] }) })
  expect(ogre).toMatchObject({ position: [420, 280], token: { side: 'foe', size: 'large' } })
})

test('hexes: a token stands in the middle of its hex, about 0.6 of a hex across; with neither, it goes where it is put', () => {
  const hexes = { size: 40, x: 40, y: 35, lines: true, numbers: true, miles: 6 }
  const map = { width: 800, height: 600, hexes }
  const middle = toPoint(hexMiddle(hexes, { col: 3, row: 4 }), 600)
  expect(tokenSpot(map, [middle[0] + 9, middle[1] - 11])).toEqual(middle)
  // Size only makes it bigger here.
  expect(tokenSpot(map, [middle[0] + 9, middle[1] - 11], 'large')).toEqual(middle)
  expect(tokenSize(map)).toBe(48)
  expect(drawnWidth(map)).toBe(48)
  // With squares too, the squares win; with neither, a fixed size on screen and no snap.
  expect(drawnWidth({ ...map, grid: { size: 70, x: 0, y: 0, lines: true } })).toBe(70)
  expect(drawnWidth({ width: 800, height: 600 })).toBe(0)
  expect(tokenSpot({ width: 800, height: 600 }, [123.4, 56.7])).toEqual([123.4, 56.7])
  expect(tokenGround(map as unknown as WorldMap).squares).toBe(false)
})

test('a drag’s path: every step to a next square counts once, going back takes one off, and the chip says how far', () => {
  const squares = { width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } } as unknown as WorldMap
  const g = tokenGround(squares)
  const s = spotsOf(squares)
  const go = (...spots: Point[]) => spots.reduce<Point[]>((path, at) => followDrag(s, path, at, g.size), [])
  // From (105, 105) one square right, one more, then diagonally down: three steps, the diagonal counting once.
  const there = go([595, 105], [595, 180], [600, 240], [520, 320])
  expect(there).toEqual([[595, 105], [595, 175], [595, 245], [525, 315]])
  // Back onto the square before: that step comes off again; a wiggle adds nothing.
  expect(go([595, 105], [595, 180], [600, 240], [520, 320], [590, 250])).toHaveLength(3)
  expect(go([595, 105], [595, 180], [595, 110], [595, 180], [595, 110])).toEqual([[595, 105]])
  // A jump fills in the squares between (three diagonal steps are three squares).
  expect(go([595, 105], [385, 315])).toEqual([[595, 105], [525, 175], [455, 245], [385, 315]])
  // Off the picture: kept to its edge.
  expect(go([595, 105], [595, -400]).at(-1)).toEqual([595, 35])
  // The chip: feet and squares (5 ft a square, or the grid's own), past the speed a warning.
  const words = (path: Point[], speed?: number, whose: 'your' | 'its' = 'your') => dragWords(g.way, path, path.at(-1)!, speed, whose)
  expect(words(there)).toEqual({ text: '15 ft · 3 squares', over: false })
  expect(words(there.slice(0, 2))).toEqual({ text: '5 ft · 1 square', over: false })
  expect(words(there.slice(0, 1))).toBeUndefined()
  const seven = go([595, 35], [595, 525])
  expect(words(seven)).toEqual({ text: '35 ft · past your speed (30 ft)', over: true })
  expect(words(seven, 35)).toEqual({ text: '35 ft · 7 squares', over: false })
  expect(words(seven, 20, 'its')).toEqual({ text: '35 ft · past its speed (20 ft)', over: true })
  expect(dragWords(tokenGround({ ...squares, grid: { size: 70, x: 0, y: 0, lines: true, feet: 10 } } as WorldMap).way, there, there[3], 30, 'your')).toEqual({ text: '30 ft · 3 squares', over: false })
  // Hexes: hexes and miles (the hex's own, else 6).
  const hexes = { width: 800, height: 600, hexes: { size: 40, x: 40, y: 35, lines: true, numbers: true } } as unknown as WorldMap
  const h = tokenGround(hexes)
  const hs = spotsOf(hexes)
  const a = toPoint(hexMiddle(hexes.hexes!, { col: 1, row: 1 }), 600)
  const b = toPoint(hexMiddle(hexes.hexes!, { col: 4, row: 1 }), 600)
  const hexPath = followDrag(hs, followDrag(hs, [], a, h.size), b, h.size)
  expect(hexPath).toHaveLength(4)
  expect(dragWords(h.way, hexPath, b, undefined, 'your')).toEqual({ text: '3 hexes · 18 miles', over: false })
  // Neither, with a scale: straight from where it stood; without one, nothing.
  const scaled = { width: 1000, height: 1000, scale: { pixels: 100, distance: 1, unit: 'miles' } } as unknown as WorldMap
  expect(dragWords(tokenGround(scaled).way, [[500, 100]], [500, 1300], undefined, 'your')).toEqual({ text: '12 miles', over: false })
  expect(dragWords(tokenGround({ width: 1000, height: 1000 } as WorldMap).way, [[500, 100]], [500, 1300], undefined, 'your')).toBeUndefined()
  // A try's way: without where it stood and where it ends, at most 60, evenly picked.
  expect(viaOf([[1, 1], [2, 2], [3, 3]])).toEqual([[2, 2]])
  const long = Array.from({ length: 102 }, (_, i): Point => [i, i])
  const via = viaOf(long)
  expect(via).toHaveLength(60)
  expect(via[0]).toEqual([1, 1])
  expect(via.at(-1)).toEqual([100, 100])
})

test('in a token’s own turn its moves add up toward its speed: two moves, a stopped one, Undo, and a new turn starts again', () => {
  const squares = { width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } } as unknown as WorldMap
  const g = tokenGround(squares)
  // The feet of a way: each step to a next square once, straight or diagonal; a jump counts the squares between.
  expect(feetOf(g, [[595, 105], [595, 175], [525, 245]])).toBe(10)
  expect(feetOf(g, [[595, 105], [385, 105]])).toBe(15)
  expect(feetOf(g, [[595, 105]])).toBe(0)
  expect(feetOf(tokenGround({ width: 800, height: 600, hexes: { size: 40, x: 40, y: 35, lines: true } } as unknown as WorldMap), [[100, 100], [300, 300]])).toBe(0)
  // A turn is its round and whose turn it is; outside a fight there is none.
  const turn1 = turnKey({ round: 2, turn: 'c-wren' })!
  const turn2 = turnKey({ round: 2, turn: 'c-foe' })!
  const turn3 = turnKey({ round: 3, turn: 'c-wren' })!
  expect(new Set([turn1, turn2, turn3]).size).toBe(3)
  expect(turnKey({ round: 2 })).toBeUndefined()
  expect(turnKey(undefined)).toBeUndefined()
  // Outside its turn each drag counts on its own; at the start of its turn, nothing yet.
  expect(feetThisTurn(NO_TALLY, undefined, 't-wren')).toBeUndefined()
  expect(feetThisTurn(NO_TALLY, turn1, 't-wren')).toBe(0)
  expect(feetTowardSpeed(15)).toBe(15)
  // Two moves add up (another token's moves are its own).
  let t = tallyMove(NO_TALLY, turn1, { id: 'n1', pin: 't-wren', feet: 15 })
  t = tallyMove(t, turn1, { id: 'n2', pin: 't-wren', feet: 10 })
  t = tallyMove(t, turn1, { id: 'n3', pin: 't-pet', feet: 20 })
  expect(feetThisTurn(t, turn1, 't-wren')).toBe(25)
  expect(feetThisTurn(t, turn1, 't-pet')).toBe(20)
  expect(feetTowardSpeed(10, feetThisTurn(t, turn1, 't-wren'))).toBe(35)
  // A move stopped on the way counts only as far as it went (the way up to where it stood).
  const way: Point[] = [[595, 105], [525, 105], [455, 105], [385, 105], [315, 105]]
  t = tallyMove(t, turn1, { id: 'n4', pin: 't-wren', feet: feetOf(g, way.slice(0, 3)) })
  expect(feetThisTurn(t, turn1, 't-wren')).toBe(35)
  // (the same move told twice counts once)
  t = tallyMove(t, turn1, { id: 'n4', pin: 't-wren', feet: 10 })
  expect(feetThisTurn(t, turn1, 't-wren')).toBe(35)
  // Undo takes that move's feet off again; a move turned down was never counted.
  t = untallyMove(t, 'n2')
  expect(feetThisTurn(t, turn1, 't-wren')).toBe(25)
  expect(untallyMove(t, 'no-such-move')).toBe(t)
  // A new turn (someone else's, or its own again next round) starts from nothing.
  expect(feetThisTurn(t, turn2, 't-wren')).toBe(0)
  expect(feetThisTurn(tallyMove(t, turn3, { id: 'n5', pin: 't-wren', feet: 5 }), turn3, 't-wren')).toBe(5)
  // The chip says it for the whole turn: so far plus this drag, warned past its speed.
  const words = (path: Point[], before?: number) => dragWords(g.way, path, path.at(-1)!, 30, 'your', before)
  expect(words(way.slice(0, 3), 0)).toEqual({ text: '10 ft this turn · 2 squares', over: false })
  expect(words(way.slice(0, 3), 25)).toEqual({ text: '35 ft this turn · past your speed (30 ft)', over: true })
  expect(words(way.slice(0, 2), 15)).toEqual({ text: '20 ft this turn · 4 squares', over: false })
  expect(words(way.slice(0, 2))).toEqual({ text: '5 ft · 1 square', over: false })
})

test('how hurt a foe looks: four words, and hit points only as whole numbers', () => {
  const c = (hp?: number, maxHp?: number, more: object = {}) => ({ hp, maxHp, ...more }) as Combatant
  // At its most or above: Unhurt; below: Hurt; half or less: Bloodied; 0 or less, or marked defeated: Down.
  expect([healthOf(c(68, 68)), healthOf(c(70, 68)), healthOf(c(67, 68)), healthOf(c(35, 68)), healthOf(c(34, 68)), healthOf(c(1, 68)), healthOf(c(0, 68)), healthOf(c(-4, 68))]).toEqual([
    'unhurt',
    'unhurt',
    'hurt',
    'hurt',
    'bloodied',
    'bloodied',
    'down',
    'down',
  ])
  expect(healthOf(c(68, 68, { defeated: true }))).toBe('down')
  // No hit points or no most typed in: no word (unless it is marked defeated).
  expect([healthOf(c(undefined, 68)), healthOf(c(20, undefined)), healthOf(c(20, 0)), healthOf(c(Number.NaN, 68))]).toEqual([undefined, undefined, undefined, undefined])
  expect(healthOf(c(undefined, undefined, { defeated: true }))).toBe('down')
  // Temporary hit points don't count.
  expect(healthOf(c(30, 68, { tempHp: 40 }))).toBe('bloodied')
  expect(HEALTH_WORDS).toEqual({ unhurt: 'Unhurt', hurt: 'Hurt', bloodied: 'Bloodied', down: 'Down' })
  // A character's own hit points: whole numbers (rounded), temporary ones only when there are some.
  expect(hpOf(c(18, 24, { tempHp: 5 }))).toEqual({ now: 18, most: 24, temp: 5 })
  expect(hpOf(c(17.6, 24, { tempHp: 0 }))).toEqual({ now: 18, most: 24 })
  expect(hpOf(c(18, undefined))).toBeUndefined()
  expect(hpIn({ now: -3, most: 24 })).toEqual({ now: -3, most: 24 })
  for (const bad of [{ now: 1.5, most: 24 }, { now: 18, most: 0 }, { now: '18', most: 24 }, { now: 18 }, { now: 18, most: 1e9 }, [18, 24], null, 'HP 18'])
    expect(hpIn(bad), JSON.stringify(bad)).toBeUndefined()
  expect(hpIn({ now: 18, most: 24, temp: -2, extra: 'x' })).toEqual({ now: 18, most: 24 })

  // What the live link adds: a foe's word, a played character's hit points, only for a token that stands for one in the fight.
  const fighters = [
    { id: 'c-orc', name: 'Orc', side: 'foe', hp: 10, maxHp: 30, entityId: 'orc' },
    { id: 'c-wren', name: 'Wren', side: 'pc', hp: 18, maxHp: 24, tempHp: 5, entityId: 'wren' },
    { id: 'c-mule', name: 'Mule', side: 'ally', hp: 2, maxHp: 11, entityId: 'mule' },
  ] as unknown as Combatant[]
  const tok = (side: 'pc' | 'ally' | 'foe', entityId?: string, fighter?: string) => ({ entityId, token: { side, ...(fighter ? { fighter } : {}) } })
  expect(liveHealth(tok('foe', 'orc'), fighters, false)).toEqual({ health: 'bloodied' })
  expect(liveHealth(tok('foe', undefined, 'c-orc'), fighters, false)).toEqual({ health: 'bloodied' })
  expect(liveHealth(tok('pc', 'wren'), fighters, true)).toEqual({ hp: { now: 18, most: 24, temp: 5 } })
  // (a character no one plays, an ally, a foe ring on a character, a token standing for no one: nothing)
  expect(liveHealth(tok('pc', 'wren'), fighters, false)).toEqual({})
  expect(liveHealth(tok('ally', 'mule'), fighters, true)).toEqual({})
  expect(liveHealth(tok('foe', 'wren'), fighters, true)).toEqual({})
  expect(liveHealth(tok('foe', 'nobody'), fighters, false)).toEqual({})
  // No fight players are told about: nothing at all.
  expect(liveHealth(tok('foe', 'orc'), undefined, false)).toEqual({})
  expect(liveHealth(tok('pc', 'wren'), [], true)).toEqual({})
})

test('the party on a map: their tokens are the player characters’, and their middle is where one marker stands', () => {
  const squares = { width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } }
  const t = (side: 'pc' | 'ally' | 'foe', position: Point) => ({ token: { side }, position })
  const tokens = [t('pc', [595, 105]), t('pc', [595, 245]), t('foe', [105, 595]), t('pc', [455, 105]), t('ally', [105, 105])]
  expect(partyTokensOf(tokens)).toHaveLength(3)
  // Their middle (548.3, 151.7), on the nearest square's middle.
  expect(partyMiddle(squares, partyTokensOf(tokens))).toEqual([525, 175])
  // With no squares or hexes, just their middle; none without tokens.
  expect(partyMiddle({ width: 700, height: 700 }, [t('pc', [100, 100]), t('pc', [200, 300])])).toEqual([150, 200])
  expect(partyMiddle(squares, [])).toBeUndefined()
})

test('tokens on one spot are fanned out round it, in a steady order and inside their square; the party goes down spaced by its widest token; speed comes from the page’s “Speed” detail', () => {
  const home: Point = [100, 100]
  const fan = fanOut(
    [
      { id: 'b', home, group: 'x' },
      { id: 'a', home, group: 'x' },
      { id: 'c', home: [300, 300], group: 'y' },
    ],
    () => 10,
  )
  // Two side by side (by id: a on the left), and a token alone is left where it is.
  expect(fan.get('a')![1]).toBeCloseTo(90)
  expect(fan.get('b')![1]).toBeCloseTo(110)
  expect(fan.get('a')![0]).toBeCloseTo(100)
  expect(fan.has('c')).toBe(false)
  const three = fanOut(['c', 'a', 'b'].map((id) => ({ id, home, group: 'x' })), () => 10)
  // (the first by id at the top)
  expect(three.get('a')![0]).toBeCloseTo(110)
  expect(three.get('a')![1]).toBeCloseTo(100)
  // However many share a square or hex, and however far out the screen would draw them (zoomed out, a
  // token is drawn wider than its square), each is drawn well inside it: a nudge snaps it back to its own.
  const onSquares = { width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } }
  const onHexes = { width: 800, height: 600, hexes: { size: 40, x: 40, y: 35, lines: true, numbers: true } }
  for (const [map, size] of [
    [onSquares, undefined],
    [onSquares, 'large'],
    [onHexes, undefined],
  ] as const)
    for (const n of [2, 3, 5, 8])
      for (const out of [70, 200]) {
        const at = tokenSpot(map, [300, 300], size)
        const spots = spotsOf(map)
        const many = fanOut(Array.from({ length: n }, (_, i) => ({ id: `t${i}`, home: at, group: 'x' })), (k) => fanRadius(k, out, spots))
        for (const [id, p] of many) {
          expect(tokenSpot(map, p, size), `${n} at ${out}: ${id}`).toEqual(at)
          // (a small nudge the far way still snaps back)
          expect(tokenSpot(map, [at[0] + (p[0] - at[0]) * 1.2, at[1] + (p[1] - at[1]) * 1.2], size)).toEqual(at)
        }
      }
  // The party put down together ("Put the whole party down", "Their own tokens"): spaced by the widest of
  // them, so Large and Gargantuan tokens never overlap one another (on squares, on hexes and on neither:
  // their middles at least as far apart as the widest is drawn).
  const fits = (map: Parameters<typeof spotsAround>[0]['map'], sizes: (string | undefined)[], across: number) => {
    const at = spotsAround({ map, onMap: [] }, [350, 350], sizes.length, sizes).map((p, i) => tokenSpot(map, p, sizes[i]))
    expect(at).toHaveLength(sizes.length)
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) expect(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]), JSON.stringify([sizes, at[i], at[j]])).toBeGreaterThanOrEqual(across - 1e-6)
  }
  fits(onSquares as Parameters<typeof spotsAround>[0]['map'], [undefined, undefined, undefined], 70)
  fits(onSquares as Parameters<typeof spotsAround>[0]['map'], ['large', undefined, 'large', 'large'], 140)
  fits({ ...onSquares, width: 1400, height: 1400 } as Parameters<typeof spotsAround>[0]['map'], ['gargantuan', undefined, 'gargantuan'], 280)
  fits(onHexes as Parameters<typeof spotsAround>[0]['map'], ['large', 'large', undefined], 1.8 * 40)
  fits({ width: 700, height: 700 } as Parameters<typeof spotsAround>[0]['map'], ['huge', 'huge'], 2 * 700 / 40)
  // (two to four on a square are drawn as before)
  expect(fanRadius(3, 70, spotsOf(onSquares))).toBeCloseTo(28)
  // On a map with neither, a fanned token dropped where it was drawn has not moved: the fan's offset comes off.
  expect(unfanned([110, 95], [110, 95], [100, 100])).toEqual([100, 100])
  expect(unfanned([120, 105], [110, 95], [100, 100])).toEqual([110, 110])
  // Speed: the first number in "Speed" (or "Speed (walk)", "Walk speed", "Walking speed", any case); a GM-only one isn't sent to players.
  const speed = (fields: { key: string; value: string; gm?: boolean }[], players = false) => speedOf({ fields }, players)
  expect(speed([{ key: 'Speed', value: '30 ft., fly 60 ft.' }])).toBe(30)
  expect(speed([{ key: 'speed (walk)', value: '25' }])).toBe(25)
  expect(speed([{ key: 'Walk speed', value: 'about 35 feet' }])).toBe(35)
  expect(speed([{ key: 'WALKING  SPEED', value: '40' }])).toBe(40)
  expect(speed([{ key: 'Swim speed', value: '40' }])).toBeUndefined()
  expect(speed([{ key: 'Speed', value: 'quick' }, { key: 'Walk speed', value: '20' }])).toBe(20)
  expect(speed([{ key: 'Speed', value: '9000' }])).toBeUndefined()
  expect(speed([{ key: 'Speed', value: '30', gm: true }])).toBe(30)
  expect(speed([{ key: 'Speed', value: '30', gm: true }], true)).toBeUndefined()
  expect(speedOf(undefined)).toBeUndefined()
})

// ---------- in the app ----------

interface MapRow extends Row {
  name: string
  imageId: string
  width: number
  height: number
  fog?: { imageId?: string }
}
interface TokenRow extends Row {
  label: string
  visibility: string
  position: Point
  color: string
  entityId?: string
  token: { side: string; fighter?: string }
}

/** Everything in a store of the app's database, read in the page. */
function readAll<T>(p: Page, store: string) {
  return p.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(store, 'readonly').objectStore(store).getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result)
          }
        }
      }),
    store,
  ) as Promise<T[]>
}
const mapNamed = async (p: Page, name: string) => (await readAll<MapRow>(p, 'maps')).find((m) => m.name === name)
const tokensOn = async (p: Page, mapId: string) => (await readAll<TokenRow & { mapId: string }>(p, 'pins')).filter((x) => x.mapId === mapId && x.token)

/** Deletes the map called name, its pins and its pictures. */
async function removeMap(p: Page, name: string) {
  const m = await mapNamed(p, name)
  if (!m) return
  const pins = (await readAll<Row & { mapId: string }>(p, 'pins')).filter((x) => x.mapId === m.id)
  await putBack(p, 'pins', pins.map((x) => [x.id, null]))
  await putBack(p, 'assets', [m.imageId, m.fog?.imageId].filter((x): x is string => !!x).map((id) => [id, null]))
  await putBack(p, 'maps', [[m.id, null]])
}

/** A new map from a plain picture w × h (made in the page), with squares of 70 and shown to players. */
async function newMap(p: Page, world: World, name: string, w = 1050, h = 700) {
  const png = await p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
      ctx.fillRect(0, 0, w, h)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h],
  )
  await open(p, `/w/${world.slug}/maps`)
  await p.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await p.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await p.waitForURL(/\/maps\/[^/]+$/)
  const m = (await mapNamed(p, name))!
  await patchRecord(p, 'maps', m.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
  return m
}

/** Where a picture point (x right, y down, in the picture's pixels) is on the screen: never off the map. */
async function onScreen(p: Page, map: { width: number; height: number }, [x, y]: Point) {
  const box = (await p.locator('.leaflet-image-layer').first().boundingBox())!
  const room = (await p.locator('.leaflet-container').first().boundingBox())!
  const at = { x: box.x + (x / map.width) * box.width, y: box.y + (y / map.height) * box.height }
  expect(at.x > room.x && at.x < room.x + room.width && at.y > room.y && at.y < room.y + room.height, 'the spot is on the map on screen').toBe(true)
  return at
}
async function clickPicture(p: Page, map: { width: number; height: number }, at: Point) {
  const s = await onScreen(p, map, at)
  await p.mouse.click(s.x, s.y)
}

/** Opens the Tokens tool, and zooms out one step so the whole picture is in view beside the panel. */
async function tokensTool(p: Page) {
  await (await mapTool(p, 'Tokens')).click()
  await expect(p.locator('.tokens-panel')).toBeVisible()
  const wide = async () => (await p.locator('.leaflet-image-layer').first().boundingBox())!.width
  const before = await wide()
  await p.locator('.leaflet-control-zoom-out').click()
  await expect.poll(wide).toBeLessThan(before * 0.7)
  await p.waitForTimeout(300)
}

const real = (e: { template?: boolean }) => e.template !== true

test('the GM puts tokens down; players get only the ones they may see, by the name they know, and the key and the printed map leave tokens out', async ({ page, world }) => {
  test.setTimeout(120_000)
  const NAME = 'Test tokens map'
  const gm = await fakeRealtime(page)
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && real(e))!
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const tv = await page.context().newPage()
  try {
    const m = await newMap(page, world, NAME)
    // Only the left part (picture x below 500) is uncovered.
    await patchRecord(page, 'maps', m.id, { fog: { on: true, shapes: [{ id: 'f1', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await tokensTool(page)
    const bar = page.locator('.tokens-bar')
    const panel = page.locator('.tokens-panel')
    // (the bar is one row; “New tokens start hidden” is under More in the panel)
    const more = panel.locator('.tokens-more')
    if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
    await expect(more.getByRole('checkbox', { name: 'New tokens start hidden' })).toBeChecked()

    // A player character and a GM-only page, found by name.
    await panel.getByRole('button', { name: 'Add a token' }).click()
    const pick = async (name: string) => {
      await panel.getByRole('combobox', { name: 'A page to put on the map' }).fill(name)
      await panel.locator('.page-picker-list button').filter({ hasText: name }).first().click()
      await expect(bar).toContainText(`Click the map where “${name}” stands.`)
    }
    await pick(pc.name)
    await clickPicture(page, m, [100, 100])
    await expect(page.locator('.map-token')).toHaveCount(1)
    await pick(secret.name)
    await clickPicture(page, m, [240, 100])
    await expect(page.locator('.undo-toast')).toContainText('hidden from players')
    // Two quick tokens: one left hidden, and one shown but under the fog.
    const quick = async (name: string, at: Point) => {
      await panel.getByRole('textbox', { name: 'A name for a token with no page' }).fill(name)
      await panel.getByRole('button', { name: 'Put down' }).click()
      await clickPicture(page, m, at)
    }
    await quick('Lurker', [380, 100])
    await more.getByRole('checkbox', { name: 'New tokens start hidden' }).uncheck()
    await quick('Sneak', [600, 400])
    await more.getByRole('checkbox', { name: 'New tokens start hidden' }).check()
    await expect(page.locator('.map-token')).toHaveCount(4)

    // What each one is: in the middle of its square; the GM-only page as "Enemy 1", hidden.
    const byLabel = async () => Object.fromEntries((await tokensOn(page, m.id)).map((t) => [t.label, { at: t.position, visibility: t.visibility, side: t.token.side, page: t.entityId ?? null }]))
    await expect.poll(byLabel).toEqual({
      [pc.name]: { at: [595, 105], visibility: 'players', side: 'pc', page: pc.id },
      'Enemy 1': { at: [595, 245], visibility: 'gm', side: 'foe', page: secret.id },
      Lurker: { at: [595, 385], visibility: 'gm', side: 'foe', page: null },
      Sneak: { at: [315, 595], visibility: 'players', side: 'foe', page: null },
    })
    // Nothing on a token holds the page's real name.
    expect(JSON.stringify(await tokensOn(page, m.id))).not.toContain(secret.name)
    // The GM's own screen says who they really are, and marks the hidden ones.
    await expect(page.locator('.map-token.hidden')).toHaveCount(2)
    // (a player character by their first name under the token; the panel keeps whole names)
    const first = pc.name.split(' ')[0]
    expect((await page.locator('.map-token .map-token-name').allTextContents()).sort()).toEqual([first, secret.name, 'Lurker', 'Sneak'].sort())
    const row = panel.locator('.token-row').filter({ hasText: secret.name })
    await expect(row).toContainText('Hidden')

    // Its card: who it is, what players see, and "Hidden from players" taken off.
    await row.getByRole('button').click()
    const card = panel.locator('.token-card')
    await expect(card.getByRole('heading')).toHaveText(secret.name)
    await expect(card.getByRole('textbox', { name: 'The name players see' })).toHaveValue('Enemy 1')
    // (a click: the box follows the saved token a moment later)
    await card.getByRole('checkbox', { name: 'Hidden from players' }).click()
    await expect.poll(async () => (await byLabel())['Enemy 1']?.visibility).toBe('players')
    await expect(page.locator('.map-token.hidden')).toHaveCount(1)
    await expect(panel.locator('.token-row').filter({ hasText: secret.name })).toContainText('players see “Enemy 1”')

    // Show this map (live): the pins sent are the character and "Enemy 1" (no page id: players can't see it),
    // never the hidden token or the one under the fog.
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    type Sent = { label: string; token?: { side: string }; entityId?: string }
    const lastPins = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload.pins as Sent[] | undefined
    await expect.poll(() => lastPins()?.map((x) => [x.label, x.token?.side ?? null, x.entityId ?? null]).sort()).toEqual(
      [
        [pc.name, 'pc', pc.id],
        ['Enemy 1', 'foe', null],
      ].sort(),
    )
    const said = JSON.stringify(gm.sent.filter((x) => x.event === 'map').map((x) => x.payload.pins))
    for (const never of [secret.name, secret.id, 'Lurker', 'Sneak']) expect(said, `“${never}”`).not.toContain(never)

    // The table screen draws those two as tokens (and nothing else as a pin).
    await open(tv, `/screen/${world.slug}`)
    await expect(tv.locator('.live-map .map-token')).toHaveCount(2)
    expect((await tv.locator('.live-map .map-token-name').allTextContents()).sort()).toEqual([first, 'Enemy 1'].sort())
    await expect(tv.locator('.live-map .leaflet-marker-icon:not(.map-token-icon):not(.token-label-icon)')).toHaveCount(0)
    const onTv = await tv.locator('.players-screen').innerHTML()
    for (const never of [secret.name, 'Lurker', 'Sneak']) expect(onTv, `“${never}”`).not.toContain(never)

    // The key and the printed map: numbered or not, a token is never in them.
    const tokens = await tokensOn(page, m.id)
    await putBack(page, 'pins', [
      ...tokens.map((t, i) => [t.id, { ...t, number: i + 1 }] as [string, Row]),
      ['test-token-well', { id: 'test-token-well', worldId: world.id, mapId: m.id, label: 'Test well', kind: 'point', position: [300, 300], color: '#e0b354', visibility: 'players', note: '', number: 9 }],
    ])
    await patchRecord(page, 'maps', m.id, { numbers: true })
    for (const copy of ['', '?copy=players']) {
      await open(page, `/w/${world.slug}/print/m/${m.id}${copy}`)
      await expect(page.locator('.print-map-key')).toContainText('Test well')
      const printed = await page.locator('.print-map').innerHTML()
      for (const never of [pc.name, secret.name, 'Enemy 1', 'Lurker', 'Sneak']) expect(printed, `“${never}” in the ${copy ? 'player' : 'GM'} copy`).not.toContain(never)
    }
    // The key beside the map: the well alone.
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await page.locator('.key-toggle').click()
    await expect(page.locator('.map-key-list li')).toHaveCount(1)
    await expect(page.locator('.map-key-list')).toContainText('Test well')

    // A token is not where a page is on a map: the character's page doesn't list this map.
    await open(page, `/w/${world.slug}/p/${pc.id}`)
    await expect(page.getByRole('heading', { name: pc.name }).first()).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByRole('link', { name: `On ${NAME}` })).toHaveCount(0)

    // The GM's view as a player: the same two tokens, by the names players know.
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.map-token')).toHaveCount(2)
    expect((await page.locator('.map-token-name').allTextContents()).sort()).toEqual([first, 'Enemy 1'].sort())
    await expect(page.locator('.tokens-panel')).toHaveCount(0)
    const seen = await page.locator('.leaflet-container').innerHTML()
    for (const never of [secret.name, 'Lurker', 'Sneak']) expect(seen, `“${never}”`).not.toContain(never)
  } finally {
    await tv.close()
    await setView(page, world, 'gm')
    await page.evaluate(() => localStorage.removeItem('atlas.tokensStartHidden'))
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await removeMap(page, NAME)
  }
})

test('a token’s picture keeps its address while it is unchanged, so the token isn’t drawn again', async ({ page, world }) => {
  const NAME = 'Test token picture map'
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  await open(page, '/')
  const was = (await getRecord(page, 'entities', pc.id))!
  try {
    const m = await newMap(page, world, NAME)
    // A portrait for the character, and its token on the map.
    await page.evaluate(async ({ worldId }) => {
      const c = document.createElement('canvas')
      c.width = c.height = 64
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#4fc3f7'
      ctx.fillRect(0, 0, 64, 64)
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id: 'test-token-portrait', worldId, name: 'portrait.png', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'players', createdAt: 1 })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    }, { worldId: world.id })
    await patchRecord(page, 'entities', pc.id, { imageId: 'test-token-portrait' })
    await putBack(page, 'pins', [['test-token-pic', { id: 'test-token-pic', worldId: world.id, mapId: m.id, label: pc.name, kind: 'point', position: [595, 105], color: PC_COLOURS[0], visibility: 'players', note: '', entityId: pc.id, token: { side: 'pc' } }]])
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    const img = page.locator('.map-token img')
    await expect(img).toHaveCount(1)
    const src = await img.getAttribute('src')
    expect(src).toMatch(/^blob:/)
    await img.evaluate((el) => ((el as HTMLElement).dataset.mark = 'still'))
    // The page changes (not its picture): the pictures are read again, and the same address is kept.
    await patchRecord(page, 'entities', pc.id, { summary: `${String(was.summary ?? '')} (changed)` })
    await page.evaluate((id) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ 'idb://ttrpg-campaign-manager/entities/': { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    }, pc.id)
    await page.waitForTimeout(800)
    await expect(img).toHaveAttribute('src', src!)
    await expect(img).toHaveAttribute('data-mark', 'still')
  } finally {
    await putBack(page, 'entities', [[pc.id, was]])
    await putBack(page, 'assets', [['test-token-portrait', null]])
    await removeMap(page, NAME)
  }
})

test('the party on a map is one marker or their own tokens, and the GM turns one into the other with one Undo (the Party tool asks first)', async ({ page, world }) => {
  test.setTimeout(90_000)
  const NAME = 'Test party ways map'
  type PinRow = Row & { mapId: string; position: Point; visibility: string; party?: boolean; token?: { side: string } }
  await open(page, '/')
  try {
    const m = await newMap(page, world, NAME)
    const onMap = async () => (await readAll<PinRow>(page, 'pins')).filter((p) => p.mapId === m.id)
    // The party marker, GM only, in the square whose middle is (385, 315).
    await putBack(page, 'pins', [['test-party-marker', { id: 'test-party-marker', worldId: world.id, mapId: m.id, label: 'The party', kind: 'point', position: [385, 315], color: '#4fc3f7', visibility: 'gm', note: '', party: true }]])
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await tokensTool(page)
    const panel = page.locator('.tokens-panel')
    const ways = panel.getByRole('group', { name: 'The party on this map' })
    await expect(ways.getByRole('button', { name: 'One marker' })).toHaveAttribute('aria-pressed', 'true')
    const size = await panel.locator('.token-list').first().locator('.token-row').count()
    expect(size).toBeGreaterThan(1)

    // Their own tokens: one for each character, round where the marker stood and hidden as it was; the marker is gone.
    await ways.getByRole('button', { name: 'Their own tokens' }).click()
    const apart = page.locator('.undo-toast').filter({ hasText: 'Everyone is on their own token now' })
    await expect(apart).toContainText(`${size} characters put down where the marker was.`)
    await expect.poll(async () => (await onMap()).filter((p) => p.token?.side === 'pc').length).toBe(size)
    const tokens = await onMap()
    expect(tokens.some((p) => p.party)).toBe(false)
    expect([...new Set(tokens.map((p) => p.visibility))]).toEqual(['gm'])
    for (const p of tokens) expect(Math.max(Math.abs(p.position[0] - 385), Math.abs(p.position[1] - 315))).toBeLessThanOrEqual(140)
    await expect(ways.getByRole('button', { name: 'Their own tokens' })).toHaveAttribute('aria-pressed', 'true')
    // One Undo: the marker back where it was, and no tokens.
    await apart.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await onMap()).map((p) => [p.id, p.position])).toEqual([['test-party-marker', [385, 315]]])
    await expect(ways.getByRole('button', { name: 'One marker' })).toHaveAttribute('aria-pressed', 'true')

    // And back the other way: their tokens become one marker, at their middle (the nearest square's), with one Undo.
    await ways.getByRole('button', { name: 'Their own tokens' }).click()
    await expect.poll(async () => (await onMap()).filter((p) => p.token).length).toBe(size)
    // The Party tool with their tokens down asks first (MAP-5), in the app's own dialog, rather than
    // putting a flag beside them: Cancel leaves everything as it was, the other button swaps them for
    // one marker (the panel's own switch, one Undo).
    // (the Party tool is on Build, the Tokens panel on Play)
    const partyTool = await mapTool(page, 'Party')
    await partyTool.click()
    const swap = page.getByRole('dialog', { name: 'Swap the party’s tokens for one marker?' })
    await swap.getByRole('button', { name: 'Cancel' }).click()
    await expect(swap).toHaveCount(0)
    await page.waitForTimeout(300)
    expect((await onMap()).filter((p) => p.token).length).toBe(size)
    expect((await onMap()).some((p) => p.party)).toBe(false)
    await expect(partyTool).not.toHaveClass(/(^|\s)on(\s|$)/)
    await partyTool.click()
    await swap.getByRole('button', { name: 'Swap for one marker' }).click()
    const swapped = page.locator('.undo-toast').filter({ hasText: 'The party is one marker now, where their tokens stood.' })
    await expect(swapped).toBeVisible()
    await expect.poll(async () => (await onMap()).filter((p) => p.token).length).toBe(0)
    expect((await onMap()).filter((p) => p.party).length).toBe(1)
    await (await mapTool(page, 'Tokens')).click()
    await expect(ways.getByRole('button', { name: 'One marker' })).toHaveAttribute('aria-pressed', 'true')
    await swapped.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await onMap()).filter((p) => p.token).length).toBe(size)
    expect((await onMap()).some((p) => p.party)).toBe(false)
    const spread = (await onMap()).filter((p) => p.token)
    await ways.getByRole('button', { name: 'One marker' }).click()
    const together = page.locator('.undo-toast').filter({ hasText: 'The party is one marker now, where their tokens stood.' })
    await expect(together).toBeVisible()
    await expect.poll(async () => (await onMap()).filter((p) => p.token).length).toBe(0)
    const marker = (await onMap()).find((p) => p.party)!
    expect(marker.position).toEqual(partyMiddle({ width: 1050, height: 700, grid: { size: 70, x: 0, y: 0, lines: true } }, spread))
    // (every token was hidden, so the marker starts hidden too)
    expect(marker.visibility).toBe('gm')
    await together.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await onMap()).filter((p) => p.token).length).toBe(size)
    expect((await onMap()).some((p) => p.party)).toBe(false)
  } finally {
    await removeMap(page, NAME)
  }
})

test('combatants that stood on a map the old way become tokens, once, when the GM opens it', async ({ page, world }) => {
  const NAME = 'Test old spots map'
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && real(e))!
  const sessions = world.dump.sessions as unknown as (Row & { number: number; playedAt?: number; lectern?: object })[]
  const session = [...sessions].sort((a, b) => b.number - a.number).find((s) => !s.playedAt) ?? sessions[0]
  await open(page, '/')
  const was = (await getRecord(page, 'sessions', session.id))!
  try {
    const m = await newMap(page, world, NAME)
    const spot = (at: Point) => ({ spot: { mapId: m.id, at } })
    const lectern = { sceneText: '', presentIds: [], rolls: [], timers: [], ...(was.lectern as object | undefined) }
    const fight = {
      round: 0,
      combatants: [
        { id: 'c-pc', name: pc.name, init: 18, side: 'pc', conditions: [], entityId: pc.id, ...spot([595, 105]) },
        { id: 'c-secret', name: secret.name, init: 15, side: 'foe', conditions: [], entityId: secret.id, ...spot([385, 315]) },
        { id: 'c-gob', name: 'Goblin', init: 9, side: 'foe', conditions: [], ...spot([455, 525]) },
        { id: 'c-far', name: 'Wolf', init: 5, side: 'foe', conditions: [], spot: { mapId: 'test-another-map', at: [10, 10] } },
      ],
    }
    await patchRecord(page, 'sessions', session.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...lectern, combat: fight } })
    await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: session.id })

    // Opened in two tabs at once: each looks again inside its own save, so one token each all the same.
    const other = await page.context().newPage()
    await other.goto('/')
    await other.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: session.id })
    await Promise.all([open(page, `/w/${world.slug}/maps/${m.id}`), open(other, `/w/${world.slug}/maps/${m.id}`)])
    await page.waitForTimeout(800)
    await other.close()
    const made = async () => Object.fromEntries((await tokensOn(page, m.id)).map((t) => [t.token.fighter, { label: t.label, at: t.position, visibility: t.visibility, page: t.entityId ?? null, side: t.token.side }]))
    // Where each stood, by the name players know; the fight hasn't started, so only the character is out in the open.
    await expect.poll(made).toEqual({
      'c-pc': { label: pc.name, at: [595, 105], visibility: 'players', page: pc.id, side: 'pc' },
      'c-secret': { label: 'Enemy 1', at: [385, 315], visibility: 'gm', page: secret.id, side: 'foe' },
      'c-gob': { label: 'Goblin', at: [455, 525], visibility: 'gm', page: null, side: 'foe' },
    })
    await expect(page.locator('.map-token')).toHaveCount(3)
    // The old spots on this map are gone; one on another map waits for that map.
    const spots = async () => Object.fromEntries(((await getRecord(page, 'sessions', session.id)) as unknown as { lectern: { combat: { combatants: { id: string; spot?: object }[] } } }).lectern.combat.combatants.map((c) => [c.id, c.spot ?? null]))
    await expect.poll(spots).toEqual({ 'c-pc': null, 'c-secret': null, 'c-gob': null, 'c-far': { mapId: 'test-another-map', at: [10, 10] } })
    // Opened again: nothing more is made.
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.map-token')).toHaveCount(3)
    await page.waitForTimeout(500)
    expect(await tokensOn(page, m.id)).toHaveLength(3)
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'sessions', [[session.id, was]])
    await removeMap(page, NAME)
  }
})

test('“Start a fight with the tokens here”: the tokens on the map become the fight’s combatants in the session in hand, each standing for its own, with one Undo; two put down by one name are numbered; names sit over every token; the bar is one row', async ({ page, world }) => {
  test.setTimeout(120_000)
  const NAME = 'Test fight from tokens map'
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  const sessions = world.dump.sessions as unknown as (Row & { number: number; playedAt?: number; lectern?: object })[]
  const session = [...sessions].sort((a, b) => b.number - a.number).find((s) => !s.playedAt) ?? sessions[0]
  await open(page, '/')
  const was = (await getRecord(page, 'sessions', session.id))!
  try {
    const m = await newMap(page, world, NAME)
    const lectern = { sceneText: '', presentIds: [], rolls: [], timers: [], ...(was.lectern as object | undefined) }
    await patchRecord(page, 'sessions', session.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...lectern, combat: { round: 0, combatants: [] } } })
    await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: session.id })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await tokensTool(page)
    const panel = page.locator('.tokens-panel')
    // The character, and two put down by one name: the second is numbered, as the Lectern numbers it.
    await panel.getByRole('button', { name: 'Add a token' }).click()
    await panel.getByRole('combobox', { name: 'A page to put on the map' }).fill(pc.name)
    await panel.locator('.page-picker-list button').filter({ hasText: pc.name }).first().click()
    await clickPicture(page, m, [100, 100])
    for (const at of [
      [240, 100],
      [380, 100],
    ] as Point[]) {
      await panel.getByRole('textbox', { name: 'A name for a token with no page' }).fill('Cutthroat')
      await panel.getByRole('button', { name: 'Put down' }).click()
      await clickPicture(page, m, at)
    }
    await expect.poll(async () => (await tokensOn(page, m.id)).map((t) => t.label).sort()).toEqual([pc.name, 'Cutthroat', 'Cutthroat 2'].sort())
    // Every name is drawn in a pane over all the tokens, so the token below never covers it.
    await expect(page.locator('.leaflet-token-names-pane .token-label-name')).toHaveCount(3)
    const z = await page.evaluate(() => [getComputedStyle(document.querySelector('.leaflet-token-names-pane')!).zIndex, getComputedStyle(document.querySelector('.leaflet-marker-pane')!).zIndex].map(Number))
    expect(z[0]).toBeGreaterThan(z[1])

    // One press: three combatants, each token standing for its own.
    await panel.getByRole('button', { name: 'Start a fight with the tokens here' }).click()
    const fighters = async () => ((await getRecord(page, 'sessions', session.id)) as unknown as { lectern: { combat: { combatants: Combatant[] } } }).lectern.combat.combatants
    await expect.poll(async () => (await fighters()).map((c) => c.name).sort()).toEqual([pc.name, 'Cutthroat', 'Cutthroat 2'].sort())
    const cs = await fighters()
    const tokens = await tokensOn(page, m.id)
    for (const t of tokens) expect(cs.find((c) => c.id === t.token.fighter)?.name, t.label).toBe(t.label)
    expect(cs.find((c) => c.name === pc.name)!.side).toBe('pc')
    // Nothing more to add, so the button goes; Add a token offers no one twice.
    await expect(panel.getByRole('button', { name: /Start a fight with the tokens here|into the fight/ })).toHaveCount(0)
    await expect(panel.getByRole('group', { name: 'Combatants not on the map' })).toHaveCount(0)
    // The bar above the map is one row, even with the fight's buttons in it.
    const bar = page.locator('.tokens-bar')
    await expect(bar.getByRole('button', { name: 'Start the fight' })).toBeVisible()
    expect((await bar.boundingBox())!.height).toBeLessThan(60)
    // One Undo: the combatants go and each token is as it was.
    await expect(page.locator('.undo-toast').last()).toContainText('in the fight now')
    await page.locator('.undo-toast').last().getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await fighters()).length).toBe(0)
    await expect.poll(async () => (await tokensOn(page, m.id)).filter((t) => t.token.fighter).length).toBe(0)
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'sessions', [[session.id, was]])
    await removeMap(page, NAME)
  }
})
