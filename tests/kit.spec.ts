import { readFileSync } from 'node:fs'
import { test as base, expect, type Browser, type Page } from '@playwright/test'
import { PORT, type Device } from './lib/server'
import { putBack, type Row } from './lib/records'
import { firstNamePair, readKitNames, swapNames } from '../src/kit/kitNames'
import { cleanKitBackup } from '../src/kit/kitFile'

/**
 * Starter kits (src/kit/), on a laptop and a phone: “Start from a kit” beside New world opens a chooser of
 * three kits; each makes a world of the GM's own whose Desk opens on “Make it yours”, every box holding
 * the kit's own name. Names changed by hand, by Surprise me and left as they are (Not now keeps the card
 * on the Desk); the party (visible to players) and the play date; one Undo puts it all back; after a
 * rename no old name is left anywhere but History; session #1 opens at the Lectern and its fight runs.
 * “Make a kit from this world” saves a kit file that holds nothing it should leave out, and a world
 * starts from it. Players get only the campaign and the party. The sums are tested without a browser.
 */
const test = base.extend<{ device: Device }>({ device: ['laptop', { option: true }] })

async function fresh(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    acceptDownloads: true,
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

type Dump = { worlds: Row[]; entities: Row[]; sessions: Row[]; campaigns: Row[]; pins: Row[]; maps: Row[]; history: Row[]; assets: Row[] }

/** Every row of one world (without files' bytes). */
function dump(page: Page, worldId: string): Promise<Dump> {
  return page.evaluate(
    (worldId) =>
      new Promise<Dump>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tables = ['worlds', 'entities', 'sessions', 'campaigns', 'pins', 'maps', 'history', 'assets'] as const
          const tx = idb.transaction([...tables], 'readonly')
          const out: Record<string, Row[]> = {}
          for (const t of tables) {
            const q = tx.objectStore(t).getAll()
            q.onsuccess = () => {
              out[t] = (q.result as Row[]).filter((r) => (t === 'worlds' ? r.id === worldId : r.worldId === worldId)).map((r) => (t === 'assets' ? { ...r, blob: undefined } : r))
            }
          }
          tx.oncomplete = () => {
            idb.close()
            resolve(out as unknown as Dump)
          }
        }
      }),
    worldId,
  )
}

const worldIdOf = (page: Page) => page.evaluate(() => new Promise<string>((resolve) => {
  const req = indexedDB.open('ttrpg-campaign-manager')
  req.onsuccess = () => {
    const q = req.result.transaction('worlds').objectStore('worlds').getAll()
    q.onsuccess = () => {
      const list = (q.result as Row[]).sort((a, b) => Number(b.createdAt) - Number(a.createdAt))
      req.result.close()
      resolve(list[0].id)
    }
  }
}))

const toast = (page: Page) => page.locator('.undo-toast')

/** From an empty shelf: Start from a kit › the kit named, to its Desk with the card open. */
async function startKit(page: Page, name: string) {
  await page.goto('/')
  await page.locator('.welcome-actions').getByRole('button', { name: 'Starter worlds' }).click()
  const chooser = page.getByRole('dialog', { name: 'Starter worlds' })
  await expect(chooser.locator('.kit-choice:not(.kit-file)')).toHaveCount(3)
  await chooser.locator('.kit-choice', { hasText: name }).click()
  await page.waitForURL(/\/w\/[^/]+\/?$/, { timeout: 60_000 })
  const card = page.locator('.kit-card')
  await expect(card).toBeVisible({ timeout: 30_000 })
  return { card, worldId: await worldIdOf(page) }
}

/** The world's text outside History, as one string, to look for old names in. */
const worldText = (d: Dump) =>
  JSON.stringify([d.worlds.map((w) => ({ name: w.name, description: w.description })), d.entities, d.sessions, d.campaigns, d.pins, d.maps, d.assets.map((a) => a.name)])

const box = (card: ReturnType<Page['locator']>, what: string) => card.locator('.kit-row', { has: card.page().locator('b', { hasText: new RegExp(`^${what}$`) }) }).locator('input')

test('the town: names changed by hand and by Surprise me, the party and the play date, one Undo, nothing old left, and the fight runs at the Lectern', async ({ browser, device }) => {
  test.setTimeout(150_000)
  const context = await fresh(browser, device)
  try {
    const page = await context.newPage()
    const { card, worldId } = await startKit(page, 'Thornwick')
    // Every box holds the kit's own name (22b), and the kit is the GM's own world, never an example.
    await expect(box(card, 'The town')).toHaveValue('Thornwick')
    await expect(box(card, 'The innkeeper')).toHaveValue('Marta Hale')
    const before = await dump(page, worldId)
    expect(before.worlds[0].example).toBeUndefined()
    expect(before.entities.every((e) => e.visibility === 'gm')).toBe(true)
    expect(before.campaigns[0].visibility).toBeUndefined()
    await box(card, 'The town').fill('Brackwater')
    await box(card, 'The innkeeper').fill('Hester Mill')
    // Surprise me on one row: a new name that is no name in the world.
    const chief = box(card, 'The bandit chief')
    await card.locator('.kit-row', { has: page.locator('b', { hasText: /^The bandit chief$/ }) }).getByRole('button', { name: /Surprise me/ }).click()
    const dealt = await chief.inputValue()
    expect(dealt).not.toBe('Corwin Vane')
    expect(before.entities.map((e) => e.name)).not.toContain(dealt)
    // Two boxes with one name can't be used.
    await box(card, 'The reeve').fill('Hester Mill')
    await expect(card.getByRole('alert')).toContainText('Two of these are called')
    await box(card, 'The reeve').fill('Odo Penhallow')
    await card.locator('#kit-party').fill('Sera\nBrannoc')
    const day = new Date(Date.now() + 5 * 86_400_000)
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    await card.locator('#kit-date').fill(date)
    await card.getByRole('button', { name: 'Use these names' }).click()
    await expect(card).toHaveCount(0)
    await expect(toast(page)).toContainText('Renamed 3 names')
    await expect(toast(page)).toContainText('added 2 player characters')

    const after = await dump(page, worldId)
    const text = worldText(after)
    for (const old of ['Thornwick', 'Marta Hale', 'Marta', 'Corwin Vane', 'Corwin']) expect(text, old).not.toContain(old)
    expect(text).toContain('Brackwater')
    expect(text).toContain(`[[${dealt}]]`)
    expect(after.worlds[0].name).toBe('Brackwater')
    expect((after.worlds[0].gmScreen as { kit?: unknown }).kit).toBeUndefined()
    // History keeps the old pages.
    expect(JSON.stringify(after.history)).toContain('Marta Hale')
    // The party is visible (12b), and everything else still GM only.
    const pcs = after.entities.filter((e) => e.type === 'pc')
    expect(pcs.map((p) => p.name).sort()).toEqual(['Brannoc', 'Sera'])
    expect(after.entities.filter((e) => e.visibility !== 'gm').map((e) => e.type)).toEqual(['pc', 'pc'])
    const s1 = after.sessions.find((s) => s.number === 1)!
    expect(s1.date).toBe(date)
    // The scenes, clues and the fight follow.
    expect(JSON.stringify(s1.prep)).not.toContain('Corwin')
    expect(JSON.stringify(s1.prep)).toContain(dealt)

    // One Undo puts every name, the party, the date and the card back.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await dump(page, worldId)).worlds[0].name).toBe('Thornwick')
    const undone = await dump(page, worldId)
    expect(undone.entities.filter((e) => e.type === 'pc')).toHaveLength(0)
    expect(worldText(undone)).toContain('Marta Hale')
    expect(worldText(undone)).not.toContain('Hester Mill')
    expect(undone.sessions[0].date).toBe('')
    expect((undone.worlds[0].gmScreen as { kit?: { names: unknown[] } }).kit?.names).toHaveLength(10)
    await expect(page.locator('.kit-desk-line')).toBeVisible()

    // Again for real, then session #1 at the Lectern: its third scene brings its fight, which runs.
    await page.locator('.kit-desk-line').getByRole('button', { name: 'Make it yours' }).click()
    await card.locator('#kit-party').fill('Sera\nBrannoc')
    await card.getByRole('button', { name: 'Keep these names' }).click()
    await expect(card).toHaveCount(0)
    const url = new URL(page.url()).pathname.replace(/\/$/, '')
    await page.goto(`${url}/s/${undone.sessions[0].id}/lectern`)
    const scene = page.locator('#lectern-scene')
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 1 of 3')
    for (let i = 2; i <= 3; i++) {
      await scene.getByRole('button', { name: /Next scene/ }).first().click()
      await expect(scene.locator('h2')).toContainText(`Scene ${i} of 3`)
    }
    const fight = page.locator('#lectern-initiative')
    await expect(fight.locator('.combatant')).toHaveCount(5)
    await fight.getByRole('button', { name: /Add the party/ }).click()
    await expect(fight.locator('.combatant')).toHaveCount(7)
    await fight.getByRole('button', { name: 'Start the fight ▶' }).click()
    await fight.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect(fight.locator('.combatant.active, .combatant[aria-current]')).toHaveCount(1)
  } finally {
    await context.close()
  }
})

test('the dungeon: Surprise me with all of them leaves no old name behind', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await fresh(browser, device)
  try {
    const page = await context.newPage()
    const { card, worldId } = await startKit(page, 'Ashcombe')
    const before = await dump(page, worldId)
    const ids = ((before.worlds[0].gmScreen as { kit: { names: { id: string }[] } }).kit.names).map((n) => n.id)
    const olds = ids.map((id) => before.entities.find((e) => e.id === id)!.name as string)
    // A player character with its player's own writing: players' words are never changed (K11).
    const own = `My debt to ${olds[0]} and ${olds[1]}.`
    await putBack(page, 'entities', [['pc-own', { id: 'pc-own', worldId, type: 'pc', name: 'Kestrel', summary: '', body: '', gmNotes: '', tags: [], visibility: 'players', playerBody: own, createdAt: 1, updatedAt: 1 }]])
    await card.getByRole('button', { name: 'Surprise me with all of them' }).click()
    const news = await card.locator('.kit-row input').evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value))
    expect(new Set(news.map((n) => n.toLowerCase())).size).toBe(news.length)
    for (const n of news) expect(olds).not.toContain(n)
    await card.getByRole('button', { name: 'Use these names' }).click()
    await expect(toast(page)).toContainText(`Renamed ${olds.length} names`)
    const after = await dump(page, worldId)
    expect(after.entities.find((e) => e.id === 'pc-own')!.playerBody).toBe(own)
    const text = worldText({ ...after, entities: after.entities.map((e) => ({ ...e, playerBody: undefined })) })
    for (const old of [...olds, 'Hollis', 'Tobin', 'Ivo']) expect(text, old).not.toContain(old)
    for (const n of news) expect(text).toContain(n)
  } finally {
    await context.close()
  }
})

test('the ship: Not now keeps the card on the Desk, Keep these names changes nothing, and players get only the campaign and the party', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await fresh(browser, device)
  try {
    const page = await context.newPage()
    const { card, worldId } = await startKit(page, 'The Restless Heron')
    await card.getByRole('button', { name: 'Not now' }).click()
    await expect(card).toHaveCount(0)
    const line = page.locator('.kit-desk-line')
    await expect(line).toBeVisible()
    // Still there after a reload, and not opened by itself again.
    await page.reload()
    await expect(line).toBeVisible()
    await expect(card).toHaveCount(0)
    const before = worldText(await dump(page, worldId))
    await line.getByRole('button', { name: 'Make it yours' }).click()
    await card.locator('#kit-party').fill('Wren')
    await card.getByRole('button', { name: 'Keep these names' }).click()
    await expect(toast(page)).toContainText('Kept the names it came with and added Wren to the party')
    await expect(line).toHaveCount(0)
    const after = await dump(page, worldId)
    expect(worldText({ ...after, entities: after.entities.filter((e) => e.type !== 'pc') })).toBe(before)

    // The player view (the GM's view as a player) has the party and nothing of the kit.
    const slug = new URL(page.url()).pathname.replace(/\/$/, '')
    await page.evaluate((id) => {
      localStorage.setItem(`viewMode.${id}`, 'player')
      localStorage.setItem(`previewAs.${id}`, '')
    }, worldId)
    await page.goto(`${slug}/everything`)
    await expect(page.locator('main')).toContainText('Wren')
    const seen = await page.locator('body').innerText()
    for (const e of after.entities.filter((x) => x.type !== 'pc' && x.name !== after.worlds[0].name)) expect(seen, String(e.name)).not.toContain(String(e.name))
    // What the server would send a joined player: only rows marked for players.
    expect(after.entities.filter((e) => e.visibility !== 'gm').map((e) => e.name)).toEqual(['Wren'])
    expect(after.sessions.every((s) => s.visibility === 'gm')).toBe(true)
    expect(after.campaigns.map((c) => c.visibility ?? 'players')).toEqual(['players'])
  } finally {
    await context.close()
  }
})

test('a kit file holds nothing it should leave out, and a world starts from it', async ({ browser, device }) => {
  test.skip(device === 'phone', 'The file part is the same on a phone; the laptop runs it.')
  test.setTimeout(150_000)
  const context = await fresh(browser, device)
  try {
    const page = await context.newPage()
    const { card, worldId } = await startKit(page, 'Thornwick')
    await card.locator('#kit-party').fill('Sera')
    await card.getByRole('button', { name: 'Keep these names' }).click()
    await expect(card).toHaveCount(0)
    // Things a kit must never carry: a page shown to a player, players' writing on a character, a played
    // session and what happened in it, a story, a token and the party marker.
    const d = await dump(page, worldId)
    const marta = d.entities.find((e) => e.name === 'Marta Hale')!
    const pc = d.entities.find((e) => e.type === 'pc')!
    const s1 = d.sessions[0]
    await putBack(page, 'entities', [
      [marta.id, { ...marta, visibility: 'players', revealedTo: ['u-secret-player'] }],
      [pc.id, { ...pc, playerBody: 'PLAYER-WRITING-HERE', hooks: [{ id: 'h', text: 'PLAYER-HOOK', at: 1 }] }],
      ['story-1', { ...marta, id: 'story-1', type: 'custom', customType: 'story', name: 'STORY-PAGE' }],
    ])
    await putBack(page, 'sessions', [
      [s1.id, { ...s1, playedAt: 1, happened: 'HAPPENED-TEXT', recap: 'RECAP-TEXT', recordings: [{ assetId: 'rec-1', transcript: { lines: [{ text: 'TRANSCRIPT-TEXT' }] } }] }],
      ['s-2', { ...s1, id: 's-2', number: 2, title: 'The next one', happened: '', recap: '', date: '2030-01-01', recordings: [] }],
    ])
    await putBack(page, 'maps', [['m-1', { id: 'm-1', worldId, name: 'Map', imageId: 'a-1', width: 100, height: 100, visibility: 'players', fog: { on: true, shapes: [{ id: 'x', kind: 'reveal' }], unseen: ['p-2'] }, createdAt: 1 }]])
    await putBack(page, 'pins', [
      ['p-1', { id: 'p-1', worldId, mapId: 'm-1', label: 'Inn', kind: 'point', position: [1, 1], color: '#fff', visibility: 'players', revealedTo: ['u-secret-player'], note: '', entityId: marta.id }],
      ['p-2', { id: 'p-2', worldId, mapId: 'm-1', label: 'Sera', kind: 'point', position: [1, 1], color: '#fff', visibility: 'players', note: '', token: { side: 'pc' }, entityId: pc.id }],
      // An ordinary pin (no token) for the player character: it goes as its page does, label and all.
      ['p-3', { id: 'p-3', worldId, mapId: 'm-1', label: 'PC-PIN-LABEL', kind: 'point', position: [2, 2], color: '#fff', visibility: 'gm', note: '', entityId: pc.id }],
    ])
    // The table's safety tools are real people's lines and veils: never in a kit file.
    await putBack(page, 'worlds', [[worldId, { ...d.worlds[0], safety: { lines: ['SAFETY-LINE'], veils: ['SAFETY-VEIL'], notes: 'SAFETY-NOTES', xcard: true } }]])
    const slug = new URL(page.url()).pathname.replace(/\/$/, '')
    await page.goto(`${slug}/settings?tab=data&at=make-kit`)
    await page.getByRole('button', { name: 'Save as a starter world…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Save as a starter world' })
    await dialog.getByRole('textbox', { name: 'The starter world’s name' }).fill('A Town of My Own')
    await dialog.getByRole('textbox', { name: 'One line about it' }).fill('A town with a problem')
    await dialog.locator('label', { hasText: 'Odo Penhallow' }).getByRole('checkbox').check()
    await dialog.getByRole('textbox', { name: 'What Odo Penhallow is' }).fill('The reeve')
    await dialog.locator('label', { hasText: 'The Wayward Goose' }).getByRole('checkbox').check()
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Save the file' }).click()
    const file = await (await download).path()
    const raw = readFileSync(file, 'utf8')
    for (const gone of ['u-secret-player', 'PLAYER-WRITING-HERE', 'PLAYER-HOOK', 'HAPPENED-TEXT', 'RECAP-TEXT', 'TRANSCRIPT-TEXT', 'STORY-PAGE', '"Sera"', 'rec-1', '"unseen"', 'PC-PIN-LABEL', 'SAFETY-LINE', 'SAFETY-VEIL', 'SAFETY-NOTES', '"safety"']) expect(raw, gone).not.toContain(gone)
    const kit = JSON.parse(raw)
    expect(kit.kit).toEqual({ title: 'A Town of My Own', line: 'A town with a problem' })
    expect(kit.entities.every((e: Row) => e.visibility === 'gm')).toBe(true)
    expect(kit.entities.some((e: Row) => e.type === 'pc')).toBe(false)
    expect(kit.sessions.map((s: Row) => [s.number, s.title, s.date])).toEqual([[1, 'The next one', '']])
    expect(kit.pins.map((p: Row) => [p.id, p.visibility])).toEqual([['p-1', 'gm']])
    expect(kit.world).not.toHaveProperty('safety')
    expect(kit.maps[0].visibility).toBe('gm')
    expect(kit.maps[0].fog).toBeUndefined()
    expect(kit.world.gmScreen.kit.names.map((n: Row) => n.what)).toEqual(['The reeve', 'The place'])

    // Start a world from it: a new world, GM only but for the campaign, with its two names to ask.
    await page.goto('/')
    await page.getByRole('button', { name: 'Starter worlds' }).first().click()
    await page.getByRole('dialog', { name: 'Starter worlds' }).locator('input[type=file]').setInputFiles(file)
    await expect(page.locator('.kit-card')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.kit-card .kit-row')).toHaveCount(2)
    // No note lies on the card's buttons (FIRSTRUN-23).
    await expect(toast(page)).toHaveCount(0)
    await box(page.locator('.kit-card'), 'The reeve').fill('Aldo Grange')
    await page.locator('.kit-card').getByRole('button', { name: 'Use these names' }).click()
    await expect(toast(page)).toContainText('Renamed one name')
    const made = await dump(page, await worldIdOf(page))
    expect(made.worlds[0].id).not.toBe(worldId)
    // It has the name and the line typed when it was saved (FIRSTRUN-5).
    expect([made.worlds[0].name, made.worlds[0].description]).toEqual(['A Town of My Own', 'A town with a problem'])
    expect(made.entities.every((e) => e.visibility === 'gm')).toBe(true)
    expect(worldText(made)).not.toContain('Odo Penhallow')
    expect(worldText(made)).toContain('Aldo Grange')

    // A plain backup is no kit file: said, and nothing made.
    const count = await page.evaluate(() => new Promise<number>((r) => { const q = indexedDB.open('ttrpg-campaign-manager'); q.onsuccess = () => { const c = q.result.transaction('worlds').objectStore('worlds').count(); c.onsuccess = () => r(c.result) } }))
    await page.goto('/')
    await page.getByRole('button', { name: 'Starter worlds' }).first().click()
    const chooser = page.getByRole('dialog', { name: 'Starter worlds' })
    await chooser.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...kit, kit: undefined })) })
    await expect(chooser.getByRole('alert')).toContainText('is a backup, not a starter world')
    expect(await page.evaluate(() => new Promise<number>((r) => { const q = indexedDB.open('ttrpg-campaign-manager'); q.onsuccess = () => { const c = q.result.transaction('worlds').objectStore('worlds').count(); c.onsuccess = () => r(c.result) } }))).toBe(count)
  } finally {
    await context.close()
  }
})

test('the sums: names swap whole and at once, first names only when safe, a kit file is read defensively', ({ device }) => {
  test.skip(device === 'phone')
  expect(swapNames('[[Thornwick]] and the Moot Hall’s seal, Thornwicks, The Moot Hall', [['Thornwick', 'Brackwater'], ['The Moot Hall', 'The Copper Hall']])).toBe(
    '[[Brackwater]] and the Copper Hall’s seal, Thornwicks, The Copper Hall',
  )
  // All at once: A to B and B to A never makes both one.
  expect(swapNames('Ann met Bea', [['Ann', 'Bea'], ['Bea', 'Ann']])).toBe('Bea met Ann')
  // Either apostrophe; never inside a word; a plain word in small letters is no name.
  expect(swapNames("The Ferrymen's Guild, the ferrymen", [['The Ferrymen’s Guild', 'The Salt League']])).toBe('The Salt League, the ferrymen')
  expect(swapNames('the old watchtower', [['The Old Watchtower', 'The Grey Tower']])).toBe('the old watchtower')
  expect(firstNamePair('Marta Hale', 'Hester Mill', ['Thornwick'], 'text')).toEqual(['Marta', 'Hester'])
  expect(firstNamePair('Mother Wenna', 'Mother Ash', [], '')).toBeUndefined()
  expect(firstNamePair('Red Annet', 'Black Sal', [], '')).toBeUndefined()
  expect(firstNamePair('Hollis Brand', 'Edwin Cole', ['Hollis Mill'], '')).toBeUndefined()
  expect(firstNamePair('Sal Brand', 'Edwin Cole', [], 'the sal of it')).toBeUndefined()
  expect(readKitNames({ names: [{ id: 'a', what: 'The town', role: 'x'.repeat(500), surprise: 'evil' }, { id: 'a', what: 'Twice' }, { id: '<b>', what: 'Bad id' }, 'junk'] })).toEqual({
    names: [{ id: 'a', what: 'The town', role: 'x'.repeat(160) }],
  })
  expect(() => cleanKitBackup({ format: 'campaign-codex-world', world: {} })).toThrow('backup, not a starter world')
  const k = cleanKitBackup({
    kit: { title: 'T', line: 'L', extra: 1 },
    world: { id: 'w', name: 'W', showing: { text: 'x' }, safety: { lines: ['L'], veils: ['V'], notes: '' }, gmScreen: { tokenLoans: { a: ['u'] }, hooks: { a: [] }, kit: { names: [{ id: 'e1', what: 'The town', role: '' }, { id: 'pc', what: 'A hero', role: '' }] } } },
    campaigns: [{ id: 'c', name: 'C', keepsake: { words: 'x' } }],
    entities: [
      { id: 'e1', type: 'location', name: 'Town', visibility: 'players', revealedTo: ['u'], playerBody: 'mine', shopOpen: true, fields: [{ key: 'Hero', value: 'H', to: 'pc' }] },
      { id: 'pc', type: 'pc', name: 'Hero', visibility: 'players' },
    ],
    sessions: [{ id: 's', campaignId: 'c', number: 4, title: 'Next', recordings: [{ assetId: 'r' }], present: ['pc'], ledger: [{}], lectern: { combat: { round: 3, combatants: [{ name: 'x' }] } } }],
    maps: [{ id: 'm', name: 'M', imageId: 'i' }],
    pins: [
      { id: 'p1', mapId: 'm', label: 'Hero camp', kind: 'point', entityId: 'pc' },
      { id: 'p2', mapId: 'm', label: 'Town', kind: 'point', entityId: 'e1', straight: true },
      // An earlier picture of the map that players were shown: no pin of the map's, and its list stays behind.
      { id: 'p3', mapId: 'm', label: '', kind: 'point', visibility: 'players', picture: true, note: '![](asset:e1000000-0000-4000-8000-000000000001)' },
    ],
    assets: [{ id: 'r', name: 'rec', mime: 'audio/webm', data: 'AAAA' }],
  })
  expect(k.kit).toEqual({ title: 'T', line: 'L' })
  expect(k.entities).toHaveLength(1)
  expect(k.entities[0]).toMatchObject({ visibility: 'gm', fields: [] })
  for (const f of ['revealedTo', 'playerBody', 'shopOpen']) expect(k.entities[0]).not.toHaveProperty(f)
  expect(k.sessions[0]).toMatchObject({ number: 1, recordings: [], date: '', lectern: { combat: { round: 0, combatants: [] } } })
  expect(k.sessions[0]).not.toHaveProperty('present')
  expect(k.campaigns[0]).not.toHaveProperty('keepsake')
  expect(k.assets).toHaveLength(0)
  expect(k.world).not.toHaveProperty('showing')
  expect(k.world).not.toHaveProperty('safety')
  expect(k.pins.map((p) => p.id)).toEqual(['p2'])
  expect(k.pins[0].straight).toBe(true)
  expect(k.world.gmScreen).toEqual({ pages: [], rolls: [], kit: { names: [{ id: 'e1', what: 'The town', role: '' }] } })
})
