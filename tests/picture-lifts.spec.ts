import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import type { PictureLayer, Pin } from '../src/db'
import { besideOf, isLiftPicture, isLiftPin, liftFileId, liftPin, liftPinId, LIFTS, liftsOn, LIFT_TAGS, withoutOldLifts } from '../src/liftPins'
import { cleanPictures, liftSteps, MOST_LIFTS, pictureWords } from '../src/pictureLayerList'
import { liftFits } from '../src/pictureFit'
import { ownPictures, picturePin, picturesOn } from '../src/mapPictures'
import { expect, test, type Page } from './fixtures'
import { CLOUD_ID, MEMBER_WORLD, memberPayload, memberServer } from './lib/member'
import { offline } from './lib/playerCopy'
import { png } from './lib/png'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { colours, device, fileOn, forget, HOME, KEY, key, layerRow, listIn, MAP, MAP_URL, openLayers, OWN, paintedSince, paler, playersGet, roof, ROOF, seed, sharedCloud, show, sync, twoDevices, UNDER, WORLD, type Device, type Layer, type Shared } from './lib/twoGms'

/**
 * “Players can lift this” (docs/notes/maps.md, “Layers players can lift”): a shown layer a player may take off
 * their own map. Players get one more painted picture for each, carried by a pin (src/liftPins.ts), and no file,
 * name or sign of any other layer.
 *
 * The same four plain colours as in tests/two-gm-pictures.spec.ts: the map is GREEN with a BLUE room, the roof over
 * the room is RED, the GM's key is PINK. With the roof lifted players have the room; they never have the key.
 */

const S = 'SECRETMARK'
const layer = (n: number, more: Partial<PictureLayer> = {}): PictureLayer => ({ id: `l${n}`, name: `Layer ${n}`, imageId: `file-${n}`, players: true, lift: true, ...more })
const liftable = (l: Layer): Layer => ({ ...l, lift: true })

test.describe('without a browser', () => {
  test.skip(({ device }) => device !== 'laptop', 'reads the code only')

  test('only a plain yes, only on a layer shown to players, and only three: the steps they make, top first, never lack a layer that isn’t liftable', () => {
    const list = cleanPictures([layer(1), layer(2, { lift: 'yes' as never }), layer(3, { players: undefined }), layer(4), { ...layer(5), lift: undefined }, layer(6), layer(7)])
    expect(list.map((l) => !!l.lift)).toEqual([true, false, false, true, false, true, false])
    expect(MOST_LIFTS).toBe(3)
    expect(liftSteps(list).map((s) => [s.n, s.name, s.on.map((l) => l.id)])).toEqual([
      [1, 'Layer 1', ['l2', 'l4', 'l5', 'l6', 'l7']],
      [2, 'Layer 4', ['l2', 'l5', 'l6', 'l7']],
      [3, 'Layer 6', ['l2', 'l5', 'l7']],
    ])
    // A review says what they can lift; not under fog, where they can't.
    expect(pictureWords({}, [layer(1), layer(2, { lift: undefined })], false, 'GM only')!.see).toContain('They can lift “Layer 1” off it')
    expect(pictureWords({ fog: { on: true } } as never, [layer(1)], false, 'GM only')!.see).not.toContain('lift')
  })

  test('what a player can lift is read from the pins they have, and is nothing on a map with fog, from a pin that is GM only or odd; an earlier picture is never one, nor one an earlier picture', () => {
    const map = { id: MAP, worldId: WORLD }
    const now = `${OWN}@50:900`
    const pins = [liftPin(map, 2, 'Floor', now), liftPin(map, 1, 'Roof', now)]
    expect(liftsOn(pins, {}, now).map((l) => [l.n, l.name, l.imageId])).toEqual([1, 2].map((n) => [n, ['Roof', 'Floor'][n - 1], liftFileId(MAP, n)]))
    expect(liftsOn(pins, { fog: { on: true, shapes: [] } }, now)).toEqual([])
    const odd = (p: Partial<Pin> | { lift: unknown }) => liftsOn([{ ...pins[1], ...p } as Pin], {}, now)
    expect(odd({})).toHaveLength(1)
    for (const p of [{ visibility: 'gm' as const }, { lift: { n: 9, name: 'x', of: now } }, { lift: { n: 1, name: 7, of: now } }, { lift: { n: 1, of: now } }, { note: 'hello' }, { note: `![](asset:${OWN})` }, { picture: undefined }, { lift: undefined }, { id: 'another' }, { id: liftPinId(MAP, 2) }]) expect(odd(p), JSON.stringify(p)).toEqual([])
    // Only beside the very picture of the map it was made with: not another, nor the same painted again (an older device does that, and leaves these), nor when nothing says.
    for (const then of [undefined, 'gone', `${KEY}@50:900`, `${OWN}@51:900`, `${OWN}@50:901`]) expect(liftsOn(pins, {}, then), then).toEqual([])
    expect(odd({ lift: { n: 1, name: 'Roof' } })).toEqual([])
    // A player's copy gives every id a tail, and says the same of the picture.
    const theirs = { id: `${OWN}@mabc`, createdAt: 1, updatedAt: 50, size: 900 } as never
    expect(besideOf(theirs)).toBe(now)
    expect(liftsOn(pins.map((p) => ({ ...p, id: `${p.id}@mabc`, mapId: `${p.mapId}@mabc` })), {}, besideOf(theirs))).toHaveLength(2)
    const sent = (time: number) => withoutOldLifts([...pins, { ...pins[0], id: 'plain', lift: undefined, picture: undefined } as Pin], [{ id: MAP, imageId: OWN }], [{ id: OWN, createdAt: 1, updatedAt: time, size: 900 } as never]).length
    expect([sent(50), sent(51)]).toEqual([3, 1])
    const age: Pin = { ...pins[1], id: 'age', lift: undefined, until: { year: 100 }, note: `![](asset:${OWN})` }
    delete age.lift
    expect(liftsOn([age], {}, now)).toEqual([])
    expect(picturesOn([...pins, { ...pins[0], until: age.until }])).toEqual([])
    expect(ownPictures([], pins, undefined)).toEqual([])
    expect([isLiftPin(pins[0]), isLiftPin(age), isLiftPicture({ tags: LIFT_TAGS }), isLiftPicture({ tags: ['map', 'drawn', 'players'] }), isLiftPicture({ tags: ['map', 'lift'] })]).toEqual([true, false, true, false, false])
    // Ids: a file's shape (the server takes no other), the same every time, and no two alike.
    const ids = [MAP, WORLD, 'm1', 'm2'].flatMap((m) => LIFTS.flatMap((n) => [liftPinId(m, n), liftFileId(m, n)]))
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(liftFileId(MAP, 1)).toBe(liftFileId(MAP, 1))
  })

  test('a lifted picture counts only when its mark says it is exactly the one the list asks for', () => {
    const want = { own: { id: 'map', stamp: 'map@1:10' }, on: [layer(2, { opacity: 0.5 })], stampOf: (id: string) => `${id}@5:50`, drawn: '' }
    const fits = (mark: string | undefined, more: Partial<typeof want> = {}, size = 99) => liftFits({ paintedFrom: mark, size }, { ...want, ...more })
    const good = '99;map@1:10|file-2@5:50*0.5'
    expect(fits(good)).toBe(true)
    expect(liftFits(undefined, want)).toBe(false)
    // no mark, another size, another layer on it, one missing, paler or more solid, an older map, an older file, the plain dark picture
    for (const bad of [undefined, '', good.replace('file-2', 'file-9'), '99;map@1:10', `${good}|file-3@5:50*1`, good.replace('0.5', '0.4'), good.replace('*0.5', '*1'), good.replace('map@1:10', 'map@0:9'), good.replace('@5:50', '@4:40'), '99;cover']) expect(fits(bad), String(bad)).toBe(false)
    expect(fits(good, {}, 98)).toBe(false)
    // nothing left on it: still only with its mark
    expect([fits('99;map@1:10', { on: [] }), fits(undefined, { on: [] })]).toEqual([true, false])
    // something on the drawing is GM only now, or something else is
    expect([fits(good, { drawn: 'ab12' }), fits(`${good}|#ab12`), fits(`${good}|#ab12`, { drawn: 'ab12' }), fits(`${good}|#ab12`, { drawn: 'cd34' })]).toEqual([false, false, true, false])
  })
})

// ---------- in the app ----------

const pinOn = async (page: Page, n = 1) => (await getRecord(page, 'pins', liftPinId(MAP, n))) as unknown as Pin | undefined
/** What a pin must say: the picture players have of the map now, by its id, time and size. */
const besideIn = async (page: Page) => besideOf((await getRecord(page, 'assets', ((await getRecord(page, 'maps', MAP)) as { playerImageId: string }).playerImageId)) as never)
const liftedOn = async (page: Page, n = 1) => colours(page, await fileOn(page, liftFileId(MAP, n)))
const tick = (page: Page, name: string) => layerRow(page, name).getByRole('checkbox', { name: 'Players can lift this' })
/** Lets players lift a layer, through its review. */
async function letLift(d: Pick<Device, 'page'>, name: string) {
  await openLayers(d.page)
  const yes = d.page.getByRole('dialog').getByRole('button', { name: 'Let players lift it' })
  // (a press within half a second of the last one on the same tick is taken for the same press, src/onePress.ts: a test is that quick, so it presses again)
  await expect(async () => {
    if (!(await yes.isVisible())) await tick(d.page, name).click({ timeout: 2000 })
    await expect(yes).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 30_000 })
  await yes.click()
  await expect(d.page.getByRole('dialog')).toHaveCount(0)
  await expect(tick(d.page, name)).toBeChecked()
}
/** What a player could fetch from the cloud of the map with layers lifted off, as the server hands it out: by a pin players get, and never with fog on. */
async function liftsInCloud(page: Page, shared: Shared) {
  const map = shared.rows.get(`maps:${MAP}`)!.data as { fog?: { on?: boolean } }
  if (map.fog?.on) return []
  const out = []
  for (const n of LIFTS) {
    const pin = shared.rows.get(`pins:${liftPinId(MAP, n)}`)
    if (pin && !pin.deleted && pin.data.visibility === 'players') out.push({ name: (pin.data.lift as { name: string }).name, ...(await colours(page, shared.files.get(liftFileId(MAP, n)))) })
  }
  return out
}
/** The same as a player's app takes it (liftsOn in src/liftPins.ts), and as the server will send it (supabase/tests/lift_guard.sql): only beside the map's picture as the cloud has it now. */
const offeredInCloud = async (page: Page, shared: Shared) => {
  const map = shared.rows.get(`maps:${MAP}`)!.data as { playerImageId?: string; imageId: string }
  const file = shared.rows.get(`assets:${map.playerImageId || map.imageId}`)
  const now = besideOf(file && !file.deleted ? (file.data as never) : undefined)
  const pins = [...shared.rows.values()].flatMap((r) => (r.table_name === 'pins' && !r.deleted && r.data.mapId === MAP ? [r.data as unknown as Pin] : []))
  const all = await liftsInCloud(page, shared)
  return liftsOn(pins, map as never, now).map((l) => all.find((x) => x.name === l.name))
}
/** The map with the roof lifted: the room, no roof, and not a dot of the GM's key. */
const ROOM = { room: expect.closeTo(4, 0), roof: 0, key: 0, dark: 0 }
async function alone(browser: Parameters<typeof device>[0], layers: Layer[], extra: Parameters<typeof seed>[2] = {}) {
  const shared = sharedCloud()
  const d = await device(browser, shared)
  await seed(d.page, layers, { synced: false, ...extra })
  return { ...d, shared }
}

test.describe('on the GM’s devices', () => {
  test.beforeEach(({ device }) => {
    test.skip(device !== 'laptop', 'no screen of its own')
    test.setTimeout(240_000)
  })

  test('the tick opens the review with the map without that layer in it, Cancel changes nothing; then a player has one more picture, and only that layer’s name with it', async ({ browser }) => {
    const { page, context } = await alone(browser, [roof(), { ...key(false), name: `${S} key` }])
    await openLayers(page)
    // Nothing to tick on a layer that is GM only.
    await expect(tick(page, 'Roof')).not.toBeChecked()
    await expect(tick(page, `${S} key`)).toHaveCount(0)
    await expect.poll(async () => ((await getRecord(page, 'maps', MAP)) as { playerImageId?: string }).playerImageId).toBeTruthy()
    const before = (await getRecord(page, 'maps', MAP)) as { playerImageId: string }
    const list = async () => JSON.stringify(((await getRecord(page, 'worlds', WORLD)) as { gmScreen?: unknown }).gmScreen)
    const was = await list()
    const theirs = await fileOn(page, before.playerImageId)

    await tick(page, 'Roof').click()
    const review = page.getByRole('dialog', { name: 'Let players lift “Roof”?' })
    const looks = review.locator('.map-age-look img')
    await expect(looks).toHaveCount(2)
    const seen = (i: number) => looks.nth(i).evaluate(async (img: HTMLImageElement) => (await img.decode(), ((b) => new Promise<string>((ok) => ((r) => ((r.onload = () => ok(String(r.result).split(',')[1])), r.readAsDataURL(b)))(new FileReader())))(await (await fetch(img.src)).blob())))
    const [whole, bare] = [await colours(page, { b64: await seen(0), type: '' }), await colours(page, { b64: await seen(1), type: '' })]
    expect(whole).toMatchObject({ room: 0, key: 0 })
    expect(whole!.roof).toBeGreaterThan(8)
    expect(bare).toMatchObject(ROOM)
    await expect(review).toContainText('The name “Roof”')
    await expect(review).toContainText(`The layer “${S} key”`)
    await review.getByRole('button', { name: 'Cancel' }).click()
    await expect(review).toHaveCount(0)
    expect(await list()).toBe(was)
    expect([await pinOn(page), await fileOn(page, liftFileId(MAP, 1))]).toEqual([undefined, undefined])
    await expect(tick(page, 'Roof')).not.toBeChecked()

    await letLift({ page }, 'Roof')
    expect(await liftedOn(page)).toMatchObject(ROOM)
    const pin = (await pinOn(page))!
    expect(pin).toEqual({ id: liftPinId(MAP, 1), worldId: WORLD, mapId: MAP, label: '', kind: 'point', color: '#000000', visibility: 'players', note: `![](asset:${liftFileId(MAP, 1)})`, picture: true, lift: { n: 1, name: 'Roof', of: await besideIn(page) } })
    // The picture of the map itself is not touched, and nothing more is on the map's record.
    expect(await getRecord(page, 'maps', MAP)).toEqual(before)
    expect(await fileOn(page, before.playerImageId)).toEqual(theirs)
    const file = (await getRecord(page, 'assets', liftFileId(MAP, 1)))!
    expect(file.visibility).toBe('gm')
    for (const no of [S, 'Roof', 'l-roof', 'l-key', KEY]) expect(JSON.stringify([pin.note, pin.label, file.name])).not.toContain(no)
    await expect(page.locator('.picture-layers')).toContainText(/and the one with a layer lifted off \d/)

    // Renamed: the new name goes with it. Unticked: GM only at once, without a question, and its file is gone; Undo brings it back.
    const name = page.getByLabel('Name of the picture “Roof”')
    await name.fill('Mill roof')
    await name.blur()
    await expect.poll(async () => (await pinOn(page))!.lift).toMatchObject({ n: 1, name: 'Mill roof' })
    await tick(page, 'Mill roof').click()
    await expect.poll(async () => (await pinOn(page))!.visibility).toBe('gm')
    expect(await fileOn(page, liftFileId(MAP, 1))).toBeUndefined()
    await page.locator('.undo-toast').last().getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await pinOn(page))!.visibility).toBe('players')
    expect(await liftedOn(page)).toMatchObject(ROOM)
    await context.close()
  })

  test('a layer whose name gives a GM only page away says so in the review', async ({ browser }) => {
    const { page, context } = await alone(browser, [{ ...roof(), name: 'Lair of Vexa Thorn' }])
    await putBack(page, 'entities', [['vexa', { id: 'vexa', worldId: WORLD, type: 'npc', name: 'Vexa Thorn', visibility: 'gm', tags: [], summary: '', body: '', gmNotes: '', createdAt: 1, updatedAt: 1 } as Row]])
    await openLayers(page)
    await tick(page, 'Lair of Vexa Thorn').click()
    await expect(page.getByRole('dialog')).toContainText('it names “Vexa Thorn”, which players can’t see')
    await context.close()
  })

  test('the roof made GM only, or deleted, takes the lifted picture from players; Undo gives back both', async ({ browser }) => {
    const { page, context, ...d } = await alone(browser, [liftable(roof()), key(false)])
    await openLayers(page)
    await expect.poll(() => liftedOn(page)).toMatchObject(ROOM)
    await show({ page, context, ...d }, 'Roof', false)
    expect((await pinOn(page))!.visibility).toBe('gm')
    expect(await fileOn(page, liftFileId(MAP, 1))).toBeUndefined()
    await page.locator('.undo-toast').last().getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await pinOn(page))!.visibility).toBe('players')
    await expect(tick(page, 'Roof')).toBeChecked()
    await page.getByRole('button', { name: 'Delete the picture “Roof”' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete the layer' }).click()
    await expect.poll(async () => (await pinOn(page))!.visibility).toBe('gm')
    expect(await fileOn(page, liftFileId(MAP, 1))).toBeUndefined()
    await context.close()
  })

  test('Undo of GM only brings “Players can lift this” back only under the name that was looked over', async ({ browser }) => {
    const { page, context } = await alone(browser, [liftable(roof())])
    await openLayers(page)
    await expect.poll(async () => (await pinOn(page))?.visibility).toBe('players')
    await show({ page } as Device, 'Roof', false)
    const name = page.getByLabel('Name of the picture “Roof”')
    await name.fill(`${S} the vampire’s lair`)
    await name.blur()
    await expect(layerRow(page, `${S} the vampire’s lair`)).toBeVisible()
    await page.locator('.undo-toast').last().getByRole('button', { name: 'Undo' }).click()
    await expect(tick(page, `${S} the vampire’s lair`)).not.toBeChecked()
    expect(JSON.stringify(await pinOn(page))).not.toContain(S)
    expect((await pinOn(page))!.visibility).toBe('gm')
    await context.close()
  })

  test('the map’s own picture painted again, by a change no lifted picture has in it: each says in the same moment that it goes with the new one', async ({ browser }) => {
    const { page, context } = await alone(browser, [liftable(roof())])
    await openLayers(page)
    await expect.poll(async () => (await pinOn(page))?.visibility).toBe('players')
    const was = await besideIn(page)
    // Looked at over and over while it changes: how often the two don't go together.
    await page.evaluate(
      ({ map, pin }) => {
        const w = window as unknown as { looks: number; apart: number }
        ;[w.looks, w.apart] = [0, 0]
        const open = indexedDB.open('ttrpg-campaign-manager')
        open.onsuccess = () => {
          const look = () => {
            const t = open.result.transaction(['maps', 'assets', 'pins'])
            const m = t.objectStore('maps').get(map)
            m.onsuccess = () => {
              const file = t.objectStore('assets').get(m.result.playerImageId)
              const p = t.objectStore('pins').get(pin)
              p.onsuccess = () => {
                w.looks++
                if (p.result.lift.of !== `${file.result.id}@${file.result.updatedAt ?? file.result.createdAt}:${file.result.size}`) w.apart++
              }
            }
            t.oncomplete = () => setTimeout(look, 2)
          }
          look()
        }
      },
      { map: MAP, pin: liftPinId(MAP, 1) },
    )
    const solid = layerRow(page, 'Roof').getByRole('slider')
    await solid.focus()
    for (let i = 0; i < 4; i++) await solid.press('ArrowLeft')
    await solid.blur()
    await page.getByRole('dialog').getByRole('button', { name: 'Change it' }).click()
    await expect.poll(() => besideIn(page)).not.toBe(was)
    expect((await pinOn(page))!.lift!.of).toBe(await besideIn(page))
    const seen = await page.evaluate(() => ((w) => [w.looks, w.apart])(window as unknown as { looks: number; apart: number }))
    expect(seen[0]).toBeGreaterThan(20)
    expect(seen[1]).toBe(0)
    await context.close()
  })

  test('until the server can hold an out-of-date one back, the tick isn’t there at all; what players can lift already stays, and can be taken back', async ({ browser }) => {
    const d = await device(browser, sharedCloud(), { guarded: false })
    await seed(d.page, [roof(), key()], { synced: false })
    const asked = d.page.waitForResponse('**/rest/v1/rpc/lifts_guarded')
    await openLayers(d.page)
    expect((await asked).status()).toBe(404)
    await expect(layerRow(d.page, 'Roof')).toBeVisible()
    await expect(d.page.locator('.picture-layer-lift')).toHaveCount(0)
    expect(await d.page.locator('.picture-layers').innerText()).not.toMatch(/lift/i)
    await d.page.goto('/')
    await seed(d.page, [liftable(roof()), key()], { synced: false })
    await openLayers(d.page)
    await expect.poll(async () => (await pinOn(d.page))?.visibility, { timeout: 20_000 }).toBe('players')
    await expect(tick(d.page, 'Key')).toHaveCount(0)
    await expect(tick(d.page, 'Roof')).toBeChecked()
    await tick(d.page, 'Roof').click()
    await expect.poll(async () => (await pinOn(d.page))?.visibility).toBe('gm')
    await expect(d.page.locator('.picture-layer-lift')).toHaveCount(0)
    await d.context.close()
  })

  test('three at most: a fourth can’t be ticked, and says why', async ({ browser }) => {
    const four = [1, 2, 3, 4].map((n): Layer => ({ id: `n${n}`, name: `Floor ${n}`, imageId: n % 2 ? ROOF : KEY, players: true }))
    const { page, context } = await alone(browser, four.map((l, i) => (i < 2 ? liftable(l) : l)))
    await openLayers(page)
    await expect(tick(page, 'Floor 4')).toBeEnabled()
    await letLift({ page }, 'Floor 3')
    await expect(tick(page, 'Floor 4')).toBeDisabled()
    await expect(layerRow(page, 'Floor 4')).toContainText('They can lift up to 3 layers of a map.')
    for (const n of LIFTS) expect((await pinOn(page, n))!.lift).toEqual({ n, name: `Floor ${n}`, of: await besideIn(page) })
    // Each step has one layer fewer: the last one is the map with only what can't be lifted (the key, here).
    expect((await liftedOn(page, 3))!.room).toBeGreaterThan(3)
    expect((await liftedOn(page, 3))!.key).toBeGreaterThan(2)
    await tick(page, 'Floor 1').click()
    await expect(tick(page, 'Floor 4')).toBeEnabled()
    await expect.poll(async () => (await pinOn(page, 3))!.visibility).toBe('gm')
    expect([(await pinOn(page, 1))!.lift, (await pinOn(page, 2))!.lift]).toMatchObject([{ n: 1, name: 'Floor 2' }, { n: 2, name: 'Floor 3' }])
    await context.close()
  })

  test('earlier pictures and lifted ones leave each other alone', async ({ browser }) => {
    const until = { year: 100 }
    const age = { id: '5f0e2f7a-cccc-4222-8333-000000000001', until, imageId: UNDER }
    const { page, context } = await alone(browser, [roof()], {
      world: { gmScreen: { pages: [], rolls: [], pictureLayers: { [MAP]: [roof()] }, mapAges: { [MAP]: [age] } }, calendar: { months: [{ name: 'Thaw', days: 30 }], weekdays: ['Day'], era: '', today: { year: 200, month: 0, day: 1 } } },
      pins: [picturePin({ id: MAP, worldId: WORLD }, age, undefined)],
    })
    const agePin = JSON.stringify(await getRecord(page, 'pins', age.id))
    await letLift({ page }, 'Roof')
    expect(JSON.stringify(await getRecord(page, 'pins', age.id))).toBe(agePin)
    const pin = JSON.stringify(await pinOn(page))
    // The GM hides the earlier picture, and takes it off the map: the lifted one stays as it is.
    await page.getByRole('button', { name: 'Map settings' }).click()
    await page.locator('.map-age .vis-control').click()
    await expect.poll(async () => (await getRecord(page, 'pins', age.id))!.visibility).toBe('gm')
    await expect(page.locator('.map-age')).toHaveCount(1)
    await page.getByRole('button', { name: /^Remove the picture up to/ }).click()
    await expect(page.locator('.map-age')).toHaveCount(0)
    expect(JSON.stringify(await pinOn(page))).toBe(pin)
    expect(await liftedOn(page)).toMatchObject(ROOM)
    await openLayers(page)
    await tick(page, 'Roof').click()
    await expect.poll(async () => (await pinOn(page))!.visibility).toBe('gm')
    expect((await getRecord(page, 'pins', age.id))!.visibility).toBe('gm')
    await context.close()
  })

  test('a piece of the drawing made GM only, where the map’s own picture wasn’t drawn again: the lifted picture with the piece on it is not the one players keep', async ({ browser }) => {
    const shape = { id: 'sec', kind: 'asset', asset: 'bm-table', at: [300, 60], size: 90, seed: 3, variant: 0, turn: 0 }
    const drawing = { background: 'stone', grid: 'none', gridSize: 50, shapes: [shape], style: 'classic', look: 'colour', biome: 'temperate', scene: 'battle', seed: 7, frame: false, underlay: { imageId: UNDER } }
    const { page, context } = await alone(browser, [liftable(roof())], { map: { drawing } })
    await page.goto(MAP_URL)
    await expect.poll(() => fileOn(page, liftFileId(MAP, 1))).toBeTruthy()
    const mark = async () => ((await getRecord(page, 'assets', liftFileId(MAP, 1))) as { paintedFrom?: string } | undefined)?.paintedFrom
    const was = await mark()
    await page.goto('/')
    await patchRecord(page, 'maps', MAP, { drawing: { ...drawing, shapes: [{ ...shape, gm: true }] } })
    await page.goto(HOME)
    await expect.poll(mark).toMatch(/\|#[0-9a-f]{32}$/)
    expect(was).not.toContain('#')
    await context.close()
  })

  test('a joined player’s own copy, as the server sends it: they lift the roof there, and nothing else of the GM’s layers is in it', async ({ browser }) => {
    const { page, context } = await alone(browser, [liftable(roof()), { ...key(false), name: `${S} key` }])
    await page.goto(MAP_URL)
    await expect.poll(async () => (await pinOn(page))?.visibility, { timeout: 15_000 }).toBe('players')
    // The server's own way with it (player_view, supabase/tests/lift_pictures.sql): the map and the pin whole, the file with no tags and a plain name, and no gmScreen. The copy gives each id a tail (src/cloud/share.ts).
    const [COPY, tail] = ['member-testcopy', '@mtestcopy']
    const [world, map, pin] = [await getRecord(page, 'worlds', WORLD), await getRecord(page, 'maps', MAP), await pinOn(page)] as unknown as Record<string, unknown>[]
    await page.goto('/')
    const { gmScreen: _g, cloud: _c, ...base } = world
    await putBack(page, 'worlds', [[COPY, { ...base, id: COPY, shared: { memberOf: 'testcopy', fetchedAt: Date.now(), me: 'u-sam', members: [{ userId: 'u-sam', name: 'Sam', role: 'player' }], claims: [], notes: [], questions: [] } } as unknown as Row]])
    await putBack(page, 'pins', [[pin.id + tail, { ...pin, id: pin.id + tail, worldId: COPY, mapId: MAP + tail } as unknown as Row]])
    const theirs = map.playerImageId as string
    await putBack(page, 'maps', [[MAP + tail, { ...map, id: MAP + tail, worldId: COPY, imageId: theirs + tail, playerImageId: undefined } as unknown as Row]])
    await page.evaluate(
      async ({ ids, tail, COPY }) => {
        const db = await new Promise<IDBDatabase>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(indexedDB.open('ttrpg-campaign-manager')))
        for (const id of ids) {
          const a = await new Promise<{ blob: Blob; mime: string; size: number; createdAt: number; updatedAt?: number }>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(db.transaction('assets').objectStore('assets').get(id)))
          const blob = new Blob([await a.blob.arrayBuffer()], { type: a.blob.type })
          const t = db.transaction('assets', 'readwrite')
          t.objectStore('assets').put({ id: id + tail, worldId: COPY, name: 'Picture', tags: [], mime: a.mime, size: a.size, blob, visibility: 'players', createdAt: a.createdAt, updatedAt: a.updatedAt })
          await new Promise((ok) => (t.oncomplete = ok))
        }
        db.close()
      },
      { ids: [theirs, liftFileId(MAP, 1)], tail, COPY },
    )
    await offline(page)
    await page.goto(`/w/${COPY}/maps/${MAP + tail}`)
    const shows = async () => {
      const b64 = await page.locator('.leaflet-map img.leaflet-image-layer').evaluate(async (i: HTMLImageElement) => ((b) => new Promise<string>((ok) => ((r) => ((r.onload = () => ok(String(r.result).split(',')[1])), r.readAsDataURL(b)))(new FileReader())))(await (await fetch(i.src)).blob()))
      const c = (await colours(page, { b64, type: '' }))!
      return [c.room > 2, c.roof > 2, c.key > 0]
    }
    await page.getByRole('button', { name: 'Lift a layer' }).click({ timeout: 20_000 })
    expect(await shows()).toEqual([false, true, false])
    await page.getByRole('group', { name: 'Lift a layer' }).getByRole('button', { name: 'Roof' }).click()
    await expect.poll(shows).toEqual([true, false, false])
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(S)
    // One that was made beside another picture than the map has now (an older version painted that again, and left this as it was) isn't offered.
    await page.getByRole('button', { name: 'Put it back' }).click()
    await patchRecord(page, 'pins', pin.id + tail, { lift: { ...(pin.lift as object), of: `${theirs}@1:1` } })
    await page.reload()
    await expect(page.locator('.leaflet-map img.leaflet-image-layer')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Lift a layer' })).toHaveCount(0)
    await context.close()
  })

  test('a backup holds the layers and not the lifted pictures; opened on another device they are painted there again, for the map’s new id', async ({ browser }) => {
    const { page, context } = await alone(browser, [liftable(roof()), key(false)])
    await page.goto(MAP_URL)
    await expect.poll(async () => (await pinOn(page))?.visibility, { timeout: 15_000 }).toBe('players')
    await page.goto(`${HOME}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    const path = (await download.path())!
    const inside = Object.entries(unzipSync(new Uint8Array(readFileSync(path)))).map(([name, bytes]) => name + (/\.json$/.test(name) ? strFromU8(bytes) : '')).join('\n')
    expect(inside).toContain(ROOF)
    for (const id of [liftPinId(MAP, 1), liftFileId(MAP, 1)]) expect(inside).not.toContain(id)
    const there = await device(browser, sharedCloud())
    await there.page.locator('input[type=file]').first().setInputFiles(path)
    await there.page.waitForURL(/\/w\/[^/]+/, { timeout: 90_000 })
    const all = <T,>(table: string) => there.page.evaluate((table) => new Promise<unknown[]>((ok) => ((q) => (q.onsuccess = () => ((r) => (r.onsuccess = () => (q.result.close(), ok(r.result.map((x: object) => ({ ...x, blob: undefined }))))))(q.result.transaction(table).objectStore(table).getAll())))(indexedDB.open('ttrpg-campaign-manager'))), table) as Promise<T[]>
    await expect.poll(async () => (await all<Pin>('pins')).filter((p) => p.lift).map((p) => [p.visibility, p.lift]), { timeout: 60_000 }).toMatchObject([['players', { n: 1, name: 'Roof' }]])
    const map = (await all<{ id: string }>('maps'))[0].id
    expect((await all<Pin>('pins')).find((p) => p.lift)).toMatchObject({ id: liftPinId(map, 1), mapId: map })
    expect(await colours(there.page, await fileOn(there.page, liftFileId(map, 1)))).toMatchObject(ROOM)
    await there.context.close()
    await context.close()
  })
})

test.describe('on two GM devices', () => {
  test.beforeEach(({ device }) => {
    test.skip(device !== 'laptop', 'no screen of its own')
    test.setTimeout(240_000)
  })
  /** No painted picture with the key on it was sent since, and it is settled: nothing more is sent or said. */
  async function settled(shared: Shared, a: Device, b: Device, from: number, never: 'key' | 'room') {
    for (const f of paintedSince(shared, from)) expect((await colours(a.page, f))![never], `a picture with the ${never} on it was sent`).toBe(0)
    const calm = shared.sent.length
    await sync([a, b], 2)
    expect(shared.sent.length, 'nothing goes back and forth').toBe(calm)
    expect([await a.page.locator('.save-warning').allInnerTexts(), (await b.page.locator('.save-warning').allInnerTexts()).filter((t) => !t.includes('was changed on two devices at the same time'))]).toEqual([[], []])
  }

  test('one lets players lift the roof while the other makes it GM only: it is GM only, and there is nothing to lift', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key(false)])
    b.line.up = false
    await letLift(a, 'Roof')
    await sync([a], 2)
    expect(await liftsInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect(await offeredInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect((await playersGet(a.page, shared))!.room, 'the map itself keeps its roof').toBe(0)
    await show(b, 'Roof', false)
    await a.page.goto(HOME)
    await b.page.goto(HOME)
    const from = shared.sent.length
    b.line.up = true
    await sync([b, a], 2)
    expect(listIn(shared)).toEqual(['Roof GM only', 'Key GM only'])
    expect(await liftsInCloud(a.page, shared)).toEqual([])
    for (const d of [a, b]) expect([(await pinOn(d.page))?.visibility ?? 'gm', await fileOn(d.page, liftFileId(MAP, 1))]).toEqual(['gm', undefined])
    await settled(shared, a, b, from, 'key')
    await a.context.close()
    await b.context.close()
  })

  test('one lets players lift the roof while the other makes a layer below it GM only: the lifted picture is painted again without that one before anything is sent', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key()])
    b.line.up = false
    await letLift(a, 'Roof')
    await sync([a], 2)
    expect((await liftsInCloud(a.page, shared))[0].key, 'the key is on it to begin with').toBeGreaterThan(2)
    await show(b, 'Key', false)
    await a.page.goto(HOME)
    await b.page.goto(HOME)
    const from = shared.sent.length
    b.line.up = true
    await sync([b, a], 2)
    expect(listIn(shared)).toEqual(['Roof shown liftable', 'Key GM only'])
    expect(await liftsInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect(await offeredInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    await settled(shared, a, b, from, 'key')
    await a.context.close()
    await b.context.close()
  })

  test('the other way round: the one that made the layer GM only was heard first, and the one that comes back has a lifted picture with it', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key()])
    b.line.up = false
    await show(a, 'Key', false)
    await sync([a], 2)
    await letLift(b, 'Roof')
    expect((await liftedOn(b.page))!.key).toBeGreaterThan(2)
    await a.page.goto(HOME)
    await b.page.goto(HOME)
    const from = shared.sent.length
    b.line.up = true
    await sync([b, a], 2)
    expect(listIn(shared)).toEqual(['Roof shown liftable', 'Key GM only'])
    expect(await liftsInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect(await offeredInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    await settled(shared, a, b, from, 'key')
    await a.context.close()
    await b.context.close()
  })

  test('a device that has the list but not a layer’s file never vouches for a lifted picture it can’t paint: its pin is GM only until the device that has the file is back', async ({ browser }) => {
    const shared = sharedCloud()
    shared.refuse.add(KEY)
    const a = await device(browser, shared)
    const b = await device(browser, shared)
    const layers = [liftable(roof()), { ...key(), opacity: undefined }, { ...roof(false), id: 'l-extra', name: 'Extra', players: true as const }]
    await seed(a.page, layers)
    await a.page.goto(MAP_URL)
    await expect.poll(async () => (await pinOn(a.page))?.visibility).toBe('players')
    await sync([a], 2)
    await a.page.goto(HOME)
    expect((await liftsInCloud(a.page, shared))[0].key).toBeGreaterThan(2)
    await seed(b.page, layers, { map: { playerImageId: ((await getRecord(a.page, 'maps', MAP)) as { playerImageId?: string }).playerImageId } })
    await forget(b.page, KEY)
    await b.page.goto(HOME)
    await sync([b], 2)
    // Nothing was changed: what came from A stands, though B couldn't have painted it.
    expect(await liftsInCloud(a.page, shared)).toHaveLength(1)
    a.line.up = false
    const from = shared.sent.length
    await show(b, 'Extra', false)
    await sync([b], 2)
    expect(await liftsInCloud(b.page, shared), 'no lifted picture B can’t vouch for').toEqual([])
    await openLayers(b.page)
    await expect(layerRow(b.page, 'Roof')).toContainText('Not yet: a picture it needs isn’t on this device')
    await b.page.goto(HOME)
    a.line.up = true
    await sync([a, b], 2)
    const now = await liftsInCloud(a.page, shared)
    expect(await offeredInCloud(a.page, shared)).toEqual(now)
    expect(now).toMatchObject([{ name: 'Roof', roof: 0, room: expect.closeTo(4, 0) }])
    expect(now[0].key).toBeGreaterThan(2)
    expect(shared.sent.length).toBeGreaterThan(from)
    const calm = shared.sent.length
    await sync([a, b], 2)
    expect(shared.sent.length).toBe(calm)
    await a.context.close()
    await b.context.close()
  })

  // (an app from before lifted pictures: a tablet nobody has told to reload, say. It makes a layer GM only, paints players' ordinary picture again, and leaves the rest)
  for (const real of [false, true])
    test(`a device on an older version of the app makes a layer GM only: from that moment no player is offered a lifted picture, until a newer device has painted it again${real ? ' (the older version itself)' : ''}`, async ({ browser }) => {
      // To run it with the older version itself: build commit 7c0b4ae, serve it (vite preview --port 4700) and say OLD_APP_PORT=4700.
      test.skip(real && !process.env.OLD_APP_PORT, 'needs the older version served on OLD_APP_PORT')
      const shared = sharedCloud()
      const a = await device(browser, shared)
      const layers = [liftable(roof()), key()]
      await seed(a.page, layers)
      await a.page.goto(MAP_URL)
      await expect.poll(async () => (await pinOn(a.page))?.visibility).toBe('players')
      await sync([a], 2)
      expect((await offeredInCloud(a.page, shared))[0]!.key, 'with the key on it, as players see it').toBeGreaterThan(2)
      await a.page.goto('about:blank')
      let old: Device | undefined
      if (real) {
        old = await device(browser, shared, { port: Number(process.env.OLD_APP_PORT) })
        await seed(old.page, layers)
        await old.page.goto(MAP_URL)
        await expect(old.page.locator('.leaflet-image-layer').first()).toBeVisible()
        await sync([old], 2)
        await show(old, 'Key', false)
        await sync([old], 3)
      } else {
        // The rows it writes: the players' picture painted again, and its list. (The older version drops the tick from the list as well; left on here, so the newer one has something to paint again.)
        const [world, map] = [shared.rows.get(`worlds:${WORLD}`)!, shared.rows.get(`maps:${MAP}`)!]
        const g = world.data.gmScreen as { pictureLayers: Record<string, Layer[]>; pictureTurns?: object }
        const file = shared.rows.get(`assets:${map.data.playerImageId as string}`)!
        shared.take([
          { ...file, data: { ...file.data, updatedAt: Date.now(), paintedFrom: undefined } },
          { ...world, data: { ...world.data, updatedAt: Date.now(), gmScreen: { ...g, pictureLayers: { [MAP]: g.pictureLayers[MAP].map((l) => (l.name === 'Key' ? { ...l, players: undefined } : l)) }, pictureTurns: { ...g.pictureTurns, 'l-key': { n: 1, players: false } } } } },
        ])
      }
      expect(listIn(shared)).toEqual([real ? 'Roof shown' : 'Roof shown liftable', 'Key GM only'])
      // (it is still in the cloud, key and all, and its pin still says players: what it goes with is gone)
      expect((await liftsInCloud(a.page, shared))[0].key).toBeGreaterThan(2)
      expect(await offeredInCloud(a.page, shared)).toEqual([])
      if (old) {
        // The roof too, and back again: still nothing.
        await show(old, 'Roof', false)
        await sync([old], 2)
        expect(await offeredInCloud(old.page, shared)).toEqual([])
        await old.context.close()
      }
      await a.page.goto(HOME)
      await sync([a], 2)
      await expect.poll(async () => await offeredInCloud(a.page, shared), { timeout: 30_000 }).toMatchObject(real ? [] : [{ name: 'Roof', ...ROOM }])
      if (real) {
        // (the older one leaves the tick out of the list it saves, so there is nothing to paint again: the pin is made GM only)
        await expect.poll(async () => (await pinOn(a.page))?.visibility, { timeout: 30_000 }).toBe('gm')
        await sync([a], 2)
      }
      expect(await liftsInCloud(a.page, shared)).toHaveLength(real ? 0 : 1)
      await a.context.close()
    })

  test('only the players’ picture itself was painted again elsewhere: the lifted ones are as they should be, and go with the new one from the next sync', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [liftable(roof()), key()])
    await expect.poll(async () => { await sync([a, b]); return (await offeredInCloud(a.page, shared)).length }, { timeout: 60_000 }).toBe(1)
    const map = shared.rows.get(`maps:${MAP}`)!
    const file = shared.rows.get(`assets:${map.data.playerImageId as string}`)!
    shared.take([{ ...file, data: { ...file.data, updatedAt: Date.now() } }])
    expect(await offeredInCloud(a.page, shared)).toEqual([])
    const from = shared.sent.length
    await expect.poll(async () => { await sync([a]); return (await offeredInCloud(a.page, shared)).length }, { timeout: 60_000 }).toBe(1)
    expect(shared.sent.length, 'nothing needed painting').toBe(from)
    await a.context.close()
    await b.context.close()
  })

  test('a layer given another name on one device while the other lets players lift it isn’t liftable: nobody was asked about that name', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key(false)])
    b.line.up = false
    await letLift(a, 'Roof')
    await sync([a], 2)
    await openLayers(b.page)
    const box = b.page.getByLabel('Name of the picture “Roof”')
    await box.fill(`${S} the vampire’s lair`)
    await box.blur()
    await expect(layerRow(b.page, `${S} the vampire’s lair`)).toBeVisible()
    await a.page.goto(HOME)
    await b.page.goto(HOME)
    b.line.up = true
    await sync([b, a], 2)
    expect(listIn(shared)).toEqual([`${S} the vampire’s lair shown`, 'Key GM only'])
    expect(await liftsInCloud(a.page, shared)).toEqual([])
    for (const r of shared.rows.values()) if (r.table_name !== 'worlds' && (r.data as { visibility?: string } | null)?.visibility === 'players') expect(JSON.stringify(r.data)).not.toContain(S)
    await a.context.close()
    await b.context.close()
  })

  test('a lifted picture’s pin under any other id is made GM only, and nobody is offered it', async ({ browser }) => {
    // (the version before gives every pin of a backup it opens a new id, these too)
    const shared = sharedCloud()
    const a = await device(browser, shared)
    const stray = { ...liftPin({ id: MAP, worldId: WORLD }, 1, 'Roof', 'x'), id: '5f0e2f7a-dddd-4222-8333-000000000009', note: `![](asset:${UNDER})` }
    await seed(a.page, [liftable(roof()), key(false)], { pins: [stray] })
    await a.page.goto(MAP_URL)
    await expect.poll(async () => [(await pinOn(a.page))?.visibility, (await getRecord(a.page, 'pins', stray.id))?.visibility], { timeout: 20_000 }).toEqual(['players', 'gm'])
    // And one on a map that has no layer to lift at all, or none any more.
    await show(a, 'Roof', false)
    await a.page.goto(HOME)
    await patchRecord(a.page, 'pins', stray.id, { visibility: 'players' })
    await a.page.goto(HOME)
    await expect.poll(async () => (await getRecord(a.page, 'pins', stray.id))?.visibility, { timeout: 20_000 }).toBe('gm')
    await sync([a], 2)
    expect([...shared.rows.values()].filter((r) => r.table_name === 'pins' && r.data?.visibility === 'players')).toEqual([])
    await a.context.close()
  })

  test('a lifted picture waiting its turn to be sent isn’t, when the GM hides a layer on it meanwhile: the one painted since goes', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [liftable(roof()), key()])
    await b.context.close()
    await openLayers(a.page)
    await sync([a])
    // Two pictures go up, the map’s and the one with the roof lifted: the first is kept on its way…
    let [started, letGo] = [() => {}, () => {}]
    const onItsWay = new Promise<void>((r) => (started = r))
    const release = new Promise<void>((r) => (letGo = r))
    shared.hold = () => (started(), release)
    await paler(a, 'Key')
    await onItsWay
    await show(a, 'Key', false)
    await a.page.waitForTimeout(1500)
    const from = shared.sent.length
    letGo()
    await sync([a], 2)
    const after = paintedSince(shared, from + 1)
    expect(after.map((f) => f.id)).toContain(liftFileId(MAP, 1))
    for (const f of after) expect((await colours(a.page, f))!.key).toBe(0)
    expect(await liftsInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect(await offeredInCloud(a.page, shared)).toMatchObject([{ name: 'Roof', ...ROOM }])
    await a.context.close()
  })

  test('a lifted picture the cloud won’t take has no pin there; the one it had before is taken back when it can’t be replaced', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key()])
    await b.context.close()
    shared.refuse.add(liftFileId(MAP, 1))
    // (not even for a moment: every row is looked at as it arrives)
    let early = 0
    const { take } = shared
    shared.take = (rows) => {
      early += rows.filter((r) => r.id === liftPinId(MAP, 1) && r.data.visibility === 'players' && !shared.files.has(liftFileId(MAP, 1))).length
      take(rows)
    }
    await letLift(a, 'Roof')
    await sync([a], 2)
    expect(await liftsInCloud(a.page, shared)).toEqual([])
    shared.refuse.clear()
    await a.page.goto(HOME)
    await sync([a], 3)
    await expect.poll(async () => (await liftsInCloud(a.page, shared)).length, { timeout: 30_000 }).toBe(1)
    expect(early, 'a pin sent before its picture').toBe(0)
    // Now the key is made GM only, and the cloud won't take the new lifted picture: the old one, with the key, is out of reach.
    shared.refuse.add(liftFileId(MAP, 1))
    await show(a, 'Key', false)
    await sync([a], 3)
    expect(await liftsInCloud(a.page, shared)).toEqual([])
    await a.context.close()
  })
})

/** What is to be sent is worked out again in mid-send when another device changed something meanwhile (mergeMoved in src/cloud/sync.ts): the pin may not slip into it then. */
test.describe('a pin players lift a layer by, worked out again in mid-send', () => {
  test.beforeEach(({ device }) => {
    test.skip(device !== 'laptop', 'no screen of its own')
    test.setTimeout(240_000)
  })
  /** Another device's change to the world. */
  const theirs = (shared: Shared, change: (g: { pictureLayers: Record<string, Layer[]>; pictureTurns?: object }) => void, more: object = {}) => {
    const row = structuredClone(shared.rows.get(`worlds:${WORLD}`)!)
    change(row.data.gmScreen as never)
    shared.take([{ table_name: 'worlds', id: WORLD, deleted: false, data: { ...row.data, ...more } }])
  }
  /** Every time such a pin goes up for players, the picture the cloud has for it at that moment, and its list. */
  function pinsSent(shared: Shared) {
    const out: { file?: { b64: string; type: string }; list: string[] }[] = []
    const { take } = shared
    shared.take = (rows) => {
      take(rows)
      for (const r of rows) if (r.id === liftPinId(MAP, 1) && r.data?.visibility === 'players') out.push({ file: shared.files.get(liftFileId(MAP, 1)), list: listIn(shared) })
    }
    return out
  }

  test('ticked again while its GM only pin is on its way: it waits for its picture, and both go up by themselves', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key(false)])
    await b.context.close()
    await openLayers(a.page)
    // Ticked and unticked with the line down: a GM only pin the cloud has never had, and no picture.
    a.line.up = false
    await letLift(a, 'Roof')
    // (as in letLift: a press too soon after the last one counts for the same press)
    await expect(async () => {
      if (await tick(a.page, 'Roof').isChecked()) await tick(a.page, 'Roof').click()
      await expect(tick(a.page, 'Roof')).not.toBeChecked({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect.poll(async () => (await pinOn(a.page))!.visibility).toBe('gm')
    await patchRecord(a.page, 'worlds', WORLD, { system: 'Mine' })
    const sent = pinsSent(shared)
    a.line.beforeLook = async () => {
      theirs(shared, () => {}, { description: 'A road.' })
      await letLift(a, 'Roof')
    }
    a.line.up = true
    await sync([a])
    await expect.poll(() => a.line.beforeLook, { timeout: 30_000 }).toBeUndefined()
    // Nobody presses anything more.
    await expect.poll(() => liftsInCloud(a.page, shared), { timeout: 30_000 }).toMatchObject([{ name: 'Roof', ...ROOM }])
    expect(shared.rows.get(`worlds:${WORLD}`)!.data).toMatchObject({ system: 'Mine', description: 'A road.' })
    for (const { file } of sent) expect(await colours(a.page, file), 'a pin sent before its picture').toMatchObject(ROOM)
    await a.context.close()
  })

  test('another device makes a layer GM only after the lifted picture with it went up, and before its pin does: the pin waits for the one without it', async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key()])
    await b.context.close()
    await openLayers(a.page)
    const sent = pinsSent(shared)
    const from = shared.sent.length
    let hidden = false
    const hideKey = () => {
      // (a sync still going from before the tick has nothing of it: this waits for the one that has just sent the picture)
      if (!paintedSince(shared, from).some((f) => f.id === liftFileId(MAP, 1))) return void (a.line.beforeLook = hideKey)
      hidden = true
      theirs(shared, (g) => {
        g.pictureLayers[MAP] = g.pictureLayers[MAP].map((l) => (l.id === 'l-key' ? { ...l, players: undefined } : l))
        g.pictureTurns = { ...g.pictureTurns, 'l-key': { n: 1, players: false } }
      })
    }
    a.line.beforeLook = hideKey
    await letLift(a, 'Roof')
    await expect.poll(() => hidden, { timeout: 30_000 }).toBe(true)
    await expect.poll(async () => (await liftsInCloud(a.page, shared)).length, { timeout: 40_000 }).toBe(1)
    expect(listIn(shared)).toEqual(['Roof shown liftable', 'Key GM only'])
    // The one with the key on it was in the cloud, out of anybody's reach.
    expect((await colours(a.page, paintedSince(shared, from).find((f) => f.id === liftFileId(MAP, 1))))!.key).toBeGreaterThan(2)
    expect(sent.length).toBeGreaterThan(0)
    for (const { file, list } of sent) expect(await colours(a.page, file), `sent with the list ${list.join(', ')}`).toMatchObject(ROOM)
    const calm = shared.sent.length
    await sync([a], 2)
    expect(shared.sent.length).toBe(calm)
    await a.context.close()
  })
})

/** What the server sends a joined player: an older server sends the pin whatever it goes with, so their app looks itself. */
test('a player’s app doesn’t offer a lifted picture that no longer goes with their map, from the moment it hears so', async ({ page, device: kind }) => {
  test.skip(kind !== 'laptop', 'the same on a phone')
  const server = await memberServer(page)
  const [RED, GREEN, BLUE] = [png(40, 30, [200, 0, 0]), png(40, 30, [0, 200, 0]), png(40, 30, [0, 0, 200])]
  // `painted`: when the map's picture was last painted; `beside`: the one the pin says it goes with.
  let [painted, beside] = [50, 50]
  let stuck = false
  const size = () => (painted === 50 ? RED : GREEN).length
  const row = (id: string, bytes: number, at: number) => ({ id, worldId: CLOUD_ID, name: 'Picture', mime: 'image/png', size: bytes, tags: [], visibility: 'gm', createdAt: 1, updatedAt: at })
  server.answers.member_world = () => ({
    body: {
      ...memberPayload([]),
      maps: [{ id: MAP, worldId: CLOUD_ID, name: 'The Mill', imageId: OWN, width: 40, height: 30, visibility: 'players', createdAt: 1 }],
      pins: [{ ...liftPin({ id: MAP, worldId: CLOUD_ID }, 1, 'Roof', `${OWN}@${beside}:${beside === 50 ? RED.length : GREEN.length}`) }],
      assets: [row(OWN, size(), painted), row(liftFileId(MAP, 1), BLUE.length, 50)],
    },
  })
  await page.route('**/functions/v1/shared-asset**', (route) => {
    const body = route.request().postDataJSON() as { ids?: string[]; id?: string }
    if (body.ids || (stuck && body.id === OWN)) return route.fulfill({ status: 404, json: {} })
    return route.fulfill({ body: body.id === OWN ? (painted === 50 ? RED : GREEN) : BLUE, contentType: 'image/png' })
  })
  const lift = page.getByRole('button', { name: 'Lift a layer' })
  const url = `/w/${MEMBER_WORLD}/maps/${MAP}@${CLOUD_ID.replaceAll('-', '').slice(0, 8)}`
  const pins = async () => (await page.evaluate(() => new Promise<{ id: string; lift?: object }[]>((ok) => ((q) => (q.onsuccess = () => ((r) => (r.onsuccess = () => (q.result.close(), ok(r.result))))(q.result.transaction('pins').objectStore('pins').getAll())))(indexedDB.open('ttrpg-campaign-manager'))))).filter((p) => p.lift)
  await page.goto(`/w/${CLOUD_ID}`)
  await page.waitForURL(/\/w\/[^/]+/)
  await expect.poll(async () => (await pins()).length, { timeout: 30_000 }).toBe(1)
  const tail = (await pins())[0].id.slice(liftPinId(MAP, 1).length)
  await page.goto(url.replace(/@.*$/, tail))
  await expect(lift).toBeVisible({ timeout: 30_000 })
  await lift.click()
  await page.getByRole('group', { name: 'Lift a layer' }).getByRole('button', { name: 'Roof' }).click()
  await expect(page.getByRole('button', { name: 'Put it back' })).toBeVisible()
  // (opened again as if a while later: one fetched a moment ago isn't asked for again)
  const again = async () => {
    const world = (await getRecord(page, 'worlds', MEMBER_WORLD)) as unknown as { shared: object }
    await patchRecord(page, 'worlds', MEMBER_WORLD, { shared: { ...world.shared, fetchedAt: 0 } })
    await page.reload()
  }
  // An older device painted the map again: gone at once, though the new picture hasn't come down yet.
  ;[painted, stuck] = [60, true]
  await again()
  await expect.poll(async () => (await pins()).length, { timeout: 30_000 }).toBe(0)
  await expect(lift).toHaveCount(0)
  // A newer one made it again beside that.
  ;[beside, stuck] = [60, false]
  await again()
  await expect(lift).toBeVisible({ timeout: 30_000 })
})

/** “Lift a layer”, on the GM's view as a player. */
test('a player lifts the roof on their own map, and puts it back: by hand and by keyboard, with the pins where they were; never on a map with fog', async ({ page, device: kind }) => {
  test.setTimeout(180_000)
  const phone = kind === 'phone'
  await page.goto('/')
  const second = { ...roof(), id: 'l-key', name: 'Key', imageId: KEY, lift: true as const }
  const wren = { id: '5f0e2f7a-dddd-4222-8333-000000000001', worldId: WORLD, mapId: MAP, label: 'The door', kind: 'point', color: '#c9a34a', visibility: 'players', note: '', position: [400, 80] }
  try {
    await seed(page, [liftable(roof()), second, { id: 'l-gm', name: `${S} plans`, imageId: UNDER }], { synced: false, pins: [wren] })
    await page.goto(MAP_URL)
    await expect.poll(async () => (await pinOn(page, 2))?.visibility, { timeout: 15_000 }).toBe('players')
    // The GM has the layers themselves, and no such button.
    await expect(page.getByRole('button', { name: 'Lift a layer' })).toHaveCount(0)
    await page.goto('/')
    await page.evaluate((id) => localStorage.setItem(`viewMode.${id}`, 'player'), WORLD)
    await page.goto(MAP_URL)
    const shows = async () => {
      const img = page.locator('.leaflet-map img.leaflet-image-layer')
      await expect(img).toHaveCount(1)
      const b64 = await img.evaluate(async (i: HTMLImageElement) => ((b) => new Promise<string>((ok) => ((r) => ((r.onload = () => ok(String(r.result).split(',')[1])), r.readAsDataURL(b)))(new FileReader())))(await (await fetch(i.src)).blob()))
      const c = (await colours(page, { b64, type: '' }))!
      return [c.room > 2, c.roof > 2, c.key > 2]
    }
    const lift = page.getByRole('button', { name: 'Lift a layer' })
    await expect(lift).toBeVisible()
    expect(await shows()).toEqual([false, true, true])
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(S)
    await expect(lift).toHaveAttribute('aria-expanded', 'false')
    const wide = (await page.locator('.leaflet-map img.leaflet-image-layer').boundingBox())!.width
    if (phone) await lift.tap()
    else {
      await lift.focus()
      await page.keyboard.press('Enter')
    }
    const group = page.getByRole('group', { name: 'Lift a layer' })
    const choices = group.locator('button[aria-pressed]')
    await expect(choices).toHaveText([/^Roof$/, /^Key\s*and “Roof”$/])
    if (phone) for (const b of [lift, ...(await choices.all())]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    // Pressing it is no press on the map, and the pins stay.
    if (phone) await choices.first().tap()
    else {
      await choices.first().focus()
      await page.keyboard.press('Space')
    }
    await expect(choices.first()).toHaveAttribute('aria-pressed', 'true')
    expect((await page.locator('.leaflet-map img.leaflet-image-layer').boundingBox())!.width, 'two quick taps never zoom the map').toBeCloseTo(wide, 0)
    await expect.poll(shows).toEqual([true, false, true])
    await expect(page.locator('.lift-layer [role=status]')).toHaveText('The map without “Roof”')
    await expect(page.locator('.leaflet-marker-icon')).not.toHaveCount(0)
    await choices.nth(1).click()
    await expect.poll(shows).toEqual([true, false, false])
    await expect(choices.first()).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.lift-layer')).toContainText('Without “Roof” and “Key”')
    // Nothing about it is kept in the world.
    expect(JSON.stringify([await getRecord(page, 'maps', MAP), await getRecord(page, 'pins', wren.id)])).not.toContain('lift')
    const back = page.getByRole('button', { name: 'Put it back' })
    if (phone) await back.tap()
    else {
      await back.focus()
      await page.keyboard.press('Enter')
    }
    await expect.poll(shows).toEqual([false, true, true])
    await expect(back).toHaveCount(0)
    if (!phone) await expect(lift).toBeFocused()
    // Lifted when the GM takes the layer back: the map is whole again, and the choice is forgotten.
    await choices.first().click()
    await expect.poll(shows).toEqual([true, false, true])
    await page.evaluate(
      (id) =>
        new Promise<void>((ok) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const t = r.result.transaction('pins', 'readwrite')
            const s = t.objectStore('pins')
            s.get(id).onsuccess = (e) => s.put({ ...(e.target as IDBRequest).result, visibility: 'gm' })
            t.oncomplete = () => (r.result.close(), ok())
          }
        }),
      liftPinId(MAP, 1),
    )
    // (written past the app, which hears of it when the map is opened again)
    await page.goto('/')
    await page.goto(MAP_URL)
    await expect.poll(shows).toEqual([false, true, true])

    // With fog on nothing is offered, though the pictures are still there.
    await page.goto('/')
    await patchRecord(page, 'pins', liftPinId(MAP, 1), { visibility: 'players' })
    await patchRecord(page, 'maps', MAP, { fog: { on: true, shapes: [{ id: 'all', mode: 'reveal', points: [[0, 0], [0, 600], [450, 600], [450, 0]] }] } })
    await page.evaluate((id) => localStorage.setItem(`viewMode.${id}`, 'gm'), WORLD)
    await page.goto(MAP_URL)
    await expect.poll(async () => ((await getRecord(page, 'maps', MAP)) as { fog: { imageId?: string } }).fog.imageId).toBeTruthy()
    await page.goto('/')
    await page.evaluate((id) => localStorage.setItem(`viewMode.${id}`, 'player'), WORLD)
    await page.goto(MAP_URL)
    await expect(page.locator('.leaflet-container')).toBeVisible()
    await expect(page.locator('.leaflet-marker-icon')).not.toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Lift a layer' })).toHaveCount(0)
  } finally {
    await page.goto('/')
    await page.evaluate((id) => localStorage.removeItem(`viewMode.${id}`), WORLD)
    const gone = (await getRecord(page, 'maps', MAP).catch(() => undefined)) as { playerImageId?: string; fog?: { imageId?: string } } | undefined
    await putBack(page, 'maps', [[MAP, null]])
    await putBack(page, 'worlds', [[WORLD, null]])
    await putBack(page, 'campaigns', [['two-c', null]])
    await putBack(page, 'pins', [[wren.id, null], ...LIFTS.map((n): [string, null] => [liftPinId(MAP, n), null])])
    await putBack(page, 'assets', [OWN, ROOF, KEY, UNDER, gone?.playerImageId, gone?.fog?.imageId, ...LIFTS.map((n) => liftFileId(MAP, n))].filter((x): x is string => !!x).map((id) => [id, null]))
  }
})
