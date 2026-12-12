import { expect, open, setView, test, type Page } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import type { Combatant, Entity, MapFog, Pin } from '../src/db'
import { ALLY_COLOUR, colourFor, FOE_COLOUR, fighterOf, initials, nameOnMap, newToken, numbered, PC_COLOURS, playersName, ringOf, sideOf, tokenFor, tokenForPlayers, tokensFirst, tokensOf, type TokenPlace } from '../src/mapTokens.ts'

/**
 * Tokens on maps (src/mapTokens.ts, the layer in src/mapTokens.tsx, the GM's panel in
 * src/mapTokensPanel.tsx), on a laptop.
 *
 * Without a browser: the name players see on a token follows the turn order's rule (a page they
 * can't see is "Enemy N" or "Ally N", never its name), a ring is only ever a plain colour, a token
 * stands for its own combatant (or a page only one combatant has), a new token starts hidden unless
 * it is a player character, and only a token marked for players and outside the fog is theirs.
 *
 * In the app: the GM puts down a player character, a GM-only page (it goes down hidden, as
 * "Enemy 1") and quick tokens; players (what Show players sends, the table screen, the GM's view as
 * a player) get the character and, once revealed, "Enemy 1" with no page id, and never a hidden
 * token or one under the fog. The key and the printed map leave tokens out, numbered or not (the one
 * web page is checked by one-file.spec.ts). Combatants that stood on a map the old way
 * (Combatant.spot) become tokens once, when the GM opens the map. Each test makes its own map and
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

// ---------- in the app ----------

type Point = [number, number]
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
  await p.locator('.map-tools').getByRole('button', { name: 'Tokens' }).click()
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
    await expect(bar.getByRole('checkbox', { name: 'New tokens start hidden' })).toBeChecked()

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
    await bar.getByRole('checkbox', { name: 'New tokens start hidden' }).uncheck()
    await quick('Sneak', [600, 400])
    await bar.getByRole('checkbox', { name: 'New tokens start hidden' }).check()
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

    // Show players: the pins sent are the character and "Enemy 1" (no page id: players can't see it),
    // never the hidden token or the one under the fog.
    await page.locator('.map-tools').getByRole('button', { name: 'Show players' }).click()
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
    await expect(tv.locator('.live-map .leaflet-marker-icon:not(.map-token-icon)')).toHaveCount(0)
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
