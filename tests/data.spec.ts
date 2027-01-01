import { strToU8, zipSync } from 'fflate'
import { expect, go, here, open, test, type Page } from './fixtures'
import { readDatabase, slugify } from './lib/world'
import { getRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'

/**
 * Keeping the GM's work safe: deleting a page (from its editor, after typing, or a new page never
 * saved) really deletes it, says what it unlinks, and Undo or Recently deleted (World settings › Data and backups) brings it back
 * with the places inside it; and a backup made from a restored backup keeps every link (prep scenes,
 * the GM screen, quest rewards, the Lectern's journey and roll call, pictures in pin notes).
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

const toast = (page: Page) => page.locator('.undo-toast')

/** A page row as the app stores it. */
const pageRow = (worldId: string, name: string, extra: Record<string, unknown> = {}): Row => ({
  id: crypto.randomUUID(),
  worldId,
  type: 'location',
  name,
  summary: '',
  body: '',
  gmNotes: '',
  visibility: 'gm',
  tags: [],
  fields: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...extra,
})

/** Removes the test's pages for good, with their history (so Recently deleted doesn't list them later). */
async function forget(page: Page, ids: string[]) {
  await putBack(
    page,
    'entities',
    ids.map((id): [string, null] => [id, null]),
  )
  await page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction('history', 'readwrite')
          const all = tx.objectStore('history').getAll()
          all.onsuccess = () => {
            for (const v of all.result as { id: string; entityId: string }[]) if (ids.includes(v.entityId)) tx.objectStore('history').delete(v.id)
          }
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    ids,
  )
}

test('deleting a page after typing in its editor deletes it, says what moves, and Restore puts it all back', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const hollow = pageRow(world.id, 'Data Test Hollow')
  const cellar = pageRow(world.id, 'Data Test Cellar', { parentId: hollow.id })
  const linker = pageRow(world.id, 'Data Test Linker', { body: 'The way down is through [[Data Test Hollow]].' })
  await open(page, `${w}/locations`)
  await putBack(page, 'entities', [
    [hollow.id, hollow],
    [cellar.id, cellar],
  ])
  try {
    await open(page, `${w}/p/${slugify(String(hollow.name))}?edit=1`)
    await page.getByPlaceholder('One line shown in lists and on map pins').fill('Typed, then deleted')
    await page.locator('form').getByRole('button', { name: 'Delete' }).click()
    // The app's own confirm, saying what moves and where to get it back.
    const dialog = page.getByRole('dialog', { name: /Delete “Data Test Hollow”/ })
    await expect(dialog).toContainText('1 place inside it will move up a level')
    await expect(dialog).toContainText('Recently deleted in World settings › Data and backups')
    await dialog.getByRole('button', { name: 'Delete it' }).click()
    await expect.poll(() => here(page)).not.toContain('/p/')
    await expect(toast(page)).toContainText('“Data Test Hollow” deleted')
    // The editor closing must not write it straight back.
    await page.waitForTimeout(1500)
    await expect(page.getByText('Saved your changes')).toHaveCount(0)
    expect(await getRecord(page, 'entities', hollow.id)).toBeUndefined()
    expect((await getRecord(page, 'entities', cellar.id))?.parentId).toBeUndefined()

    // Recently deleted (World settings › Data and backups) brings it back, with the place inside it.
    await go(page, `${w}/settings?tab=data&at=deleted`)
    await page.locator('li', { hasText: 'Data Test Hollow' }).getByRole('button', { name: 'Restore' }).click()
    // It says so, with the way to it (FIRSTRUN-30).
    await expect(page.locator('.undo-toast')).toContainText('“Data Test Hollow” is back.')
    await expect(page.locator('.undo-toast').getByRole('button', { name: 'Open it' })).toBeVisible()
    await expect.poll(async () => (await getRecord(page, 'entities', hollow.id))?.name).toBe('Data Test Hollow')
    await expect.poll(async () => (await getRecord(page, 'entities', cellar.id))?.parentId).toBe(hollow.id)

    // Delete from the page's own menu, then Undo: back again, with the place inside it.
    await open(page, `${w}/p/${slugify(String(hollow.name))}`)
    const toggle = page.locator('.page-more-toggle')
    if (await toggle.isVisible()) await toggle.click()
    await page.locator('.page-more').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete it' }).click()
    await expect.poll(() => here(page)).not.toContain('/p/')
    expect(await getRecord(page, 'entities', hollow.id)).toBeUndefined()
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', hollow.id))?.name).toBe('Data Test Hollow')
    await expect.poll(async () => (await getRecord(page, 'entities', cellar.id))?.parentId).toBe(hollow.id)

    // A link to it on another page, once it's deleted, says so and offers Restore (not “No page yet”).
    await putBack(page, 'entities', [[linker.id, linker]])
    await open(page, `${w}/p/${slugify(String(hollow.name))}`)
    if (await toggle.isVisible()) await toggle.click()
    await page.locator('.page-more').getByRole('button', { name: 'Delete' }).click()
    const asked = page.getByRole('dialog')
    await expect(asked).toContainText('1 other page links to it (Data Test Linker). The link waits as a plain name and works again if it comes back.')
    await expect(asked).not.toContainText('Restore puts them back')
    await asked.getByRole('button', { name: 'Delete it' }).click()
    await expect.poll(async () => getRecord(page, 'entities', hollow.id)).toBeUndefined()
    await open(page, `${w}/p/${slugify(String(linker.name))}`)
    await page.locator('.markdown [data-missing]').first().click()
    const card = page.getByRole('dialog', { name: 'Data Test Hollow was deleted' })
    await expect(card).toContainText('“Data Test Hollow” was deleted')
    await card.getByRole('button', { name: 'Restore it' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', hollow.id))?.name).toBe('Data Test Hollow')
    await expect(page.locator('.markdown a.wikilink', { hasText: 'Data Test Hollow' })).toBeVisible()
  } finally {
    await forget(page, [hollow.id, cellar.id, linker.id])
  }
})

test('a new page that was never saved, typed in and deleted, leaves nothing behind', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const count = async () => (await readDatabase(page)).entities.length
  await open(page, `${w}/npcs`)
  const pages = await count()
  let made: string | undefined
  try {
    await page.getByRole('button', { name: /^\+ New NPC/ }).first().click()
    const blank = page.getByRole('menuitem', { name: 'Blank page' })
    if (await blank.isVisible()) await blank.click()
    await expect.poll(() => here(page)).toMatch(/\?edit=1&new=1$/)
    made = here(page).match(/\/p\/([^?]+)/)?.[1]
    await page.getByPlaceholder('Name this npc').fill('Data Test Never Saved')
    await page.locator('form').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete it' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/npcs`)
    await page.waitForTimeout(1500)
    await expect(page.getByText('Saved your changes')).toHaveCount(0)
    expect(await count()).toBe(pages)
  } finally {
    const left = (await readDatabase(page)).entities.filter((e) => e.name === 'Data Test Never Saved' || e.id === made).map((e) => e.id)
    if (left.length) await forget(page, left)
  }
})

test('a backup of a restored backup keeps every link: prep scenes, GM screen, a campaign’s keepsake and its draft, rewards, journey, roll call, who was there, fighters on the map, a map’s layers and earlier pictures, and pictures', async ({ page }) => {
  const W = crypto.randomUUID()
  const [place, npc, pc, sword, table, quest, camp, sess, sound, asset, map, pin] = Array.from({ length: 12 }, () => crypto.randomUUID())
  const now = Date.now()
  const ent = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ ...pageRow(W, name, extra), id })
  const dot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const backup = {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'Data Test Import', description: '', system: 'System agnostic', createdAt: now, updatedAt: now, gmScreen: { pages: [npc], rolls: [], clockFills: { 'clock-1': { pageId: npc, every: 2, next: { year: 1, month: 0, day: 3 } } }, revealOn: { [npc]: { year: 1, month: 0, day: 5 } }, usedLines: { [table]: ['wolves'] }, fromNotes: { [npc]: { file: 'Innkeeper.md', note: 'n', page: 'p' } }, pictureLayers: { [map]: [{ id: 'over-1', name: 'Roof', imageId: asset, off: true }] }, mapLayers: { [map]: [{ name: 'Roads', off: true }] }, mapAges: { [map]: [{ id: 'age-1', until: { year: 1 }, imageId: asset }] }, storyNotes: { [quest]: { session: sess, used: ['h:1'] } }, keepsakes: { [camp]: { epilogues: { [pc]: 'Draft: Hero opens an inn.' }, closing: 'Draft closing.' } } } },
    campaigns: [{ id: camp, worldId: W, name: 'Camp', description: '', system: '', status: 'active', createdAt: now, keepsake: { at: now, epilogues: { [pc]: 'Hero went home.' }, closing: 'Thank you all.' } }],
    entities: [
      ent(place, 'The Inn'),
      ent(npc, 'The Innkeeper', { type: 'npc', fields: [{ key: 'Works at', value: 'The Inn', to: place }, { key: 'Mood', value: 'Grim' }] }),
      ent(pc, 'Hero', { type: 'pc', campaignId: camp }),
      ent(sword, 'Sword', { type: 'item' }),
      ent(table, 'Road encounters', { type: 'table', entries: ['wolves'] }),
      ent(quest, 'Find the sword', { type: 'quest', questStatus: 'open', rewards: [{ id: 'r1', text: 'a sword', itemId: sword }] }),
    ],
    maps: [{ id: map, worldId: W, name: 'Map', imageId: asset, width: 1, height: 1, visibility: 'gm', createdAt: now }],
    pins: [{ id: pin, worldId: W, mapId: map, label: 'Pin', kind: 'point', position: [0, 0], color: '#000', visibility: 'gm', note: `![dot](asset:${asset})` }],
    sounds: [{ id: sound, worldId: W, name: 'Rain', source: 'file', assetId: asset, loop: true, volume: 1, group: 'Ambience', createdAt: now }],
    boards: [],
    sessions: [
      {
        id: sess,
        worldId: W,
        campaignId: camp,
        number: 1,
        title: 'One',
        date: '',
        notes: '',
        recap: '',
        visibility: 'gm',
        entityIds: [],
        present: [pc],
        recordings: [],
        createdAt: now,
        prep: {
          strongStart: '',
          clues: [],
          encounters: [],
          scenes: [{ id: 'sc1', text: 'Arrive', done: false, placeId: place, pinId: pin, presentIds: [npc], soundIds: [sound], revealIds: [npc], show: { kind: 'page', entityId: place } }],
          trip: { mapId: map, stops: [{ at: [0, 0] }, { at: [1, 1], name: 'The Inn', entityId: place }], distance: 3, unit: 'miles', pace: 'foot', to: 'The Inn', toId: place },
        },
        lectern: {
          sceneText: '',
          presentIds: [],
          combat: { round: 1, combatants: [{ id: 'f1', name: 'Hero', init: 10, side: 'pc', conditions: [], entityId: pc, spot: { mapId: map, at: [0, 0] } }] },
          rolls: [],
          journey: { to: 'x', toId: place, distance: 1, unit: 'mi', pace: 'normal', travelled: 0, encounterTableId: table, days: [] },
          rollCall: { id: 'rc', label: 'Perception', dice: 'd20', to: [pc], at: now, answers: [{ id: 'a1', entityId: pc, who: 'Hero', expr: 'd20', total: 12, detail: '12' }] },
        },
      },
    ],
    assets: [{ id: asset, worldId: W, name: 'dot.png', mime: 'image/png', size: 68, tags: [], visibility: 'gm', createdAt: now, data: dot }],
  }

  /** Checks an imported copy points at its own pages, sounds and pictures, never the originals' ids. */
  const check = async (worldId: string) => {
    const read = (table: string) =>
      page.evaluate(
        ({ table, worldId }) =>
          new Promise<Record<string, unknown>[]>((resolve, reject) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onerror = () => reject(req.error)
            req.onsuccess = () => {
              const idb = req.result
              const all = idb.transaction(table, 'readonly').objectStore(table).getAll()
              all.onsuccess = () => {
                idb.close()
                resolve((all.result as Record<string, unknown>[]).filter((r) => (table === 'worlds' ? r.id : r.worldId) === worldId))
              }
            }
          }),
        { table, worldId },
      )
    const ents = (await read('entities')) as { id: string; name: string; rewards?: { itemId?: string }[] }[]
    const id = (name: string) => ents.find((e) => e.name === name)!.id
    // A link detail still points at its page (B14): the copy's own Inn, never the original's id.
    expect((ents.find((e) => e.name === 'The Innkeeper') as unknown as { fields: { key: string; value: string; to?: string }[] }).fields).toEqual([
      { key: 'Works at', value: 'The Inn', to: id('The Inn') },
      { key: 'Mood', value: 'Grim' },
    ])
    const [w] = (await read('worlds')) as {
      gmScreen: { pictureLayers: Record<string, unknown>; keepsakes: Record<string, { epilogues: Record<string, string>; closing?: string }>; pages: string[]; clockFills: Record<string, { pageId: string }>; revealOn: Record<string, unknown>; usedLines: Record<string, string[]>; fromNotes: Record<string, unknown>; mapLayers: Record<string, unknown>; mapAges: Record<string, { imageId: string }[]>; storyNotes: Record<string, { session: string; used: string[] }> }
    }[]
    expect(w.gmScreen.pages).toEqual([id('The Innkeeper')])
    // A campaign's keepsake (DATASAFE-4): the one given to players keeps each epilogue under its character's
    // new page, and the GM's draft waits under the new campaign. They came back filed under ids nothing looks up.
    const [c] = (await read('campaigns')) as { id: string; keepsake: { epilogues: Record<string, string>; closing: string } }[]
    expect(c.keepsake.epilogues).toEqual({ [id('Hero')]: 'Hero went home.' })
    expect(c.keepsake.closing).toBe('Thank you all.')
    expect(w.gmScreen.keepsakes).toEqual({ [c.id]: { epilogues: { [id('Hero')]: 'Draft: Hero opens an inn.' }, closing: 'Draft closing.' } })
    // A table's used lines and a page's Obsidian note follow their pages.
    expect(w.gmScreen.usedLines).toEqual({ [id('Road encounters')]: ['wolves'] })
    expect(Object.keys(w.gmScreen.fromNotes)).toEqual([id('The Innkeeper')])
    // A clock that fills by itself and a page that reveals on a world day keep pointing at their page.
    expect(w.gmScreen.clockFills['clock-1'].pageId).toBe(id('The Innkeeper'))
    expect(Object.keys(w.gmScreen.revealOn)).toEqual([id('The Innkeeper')])
    expect(ents.find((e) => e.name === 'Find the sword')!.rewards![0].itemId).toBe(id('Sword'))
    const sounds = (await read('sounds')) as { id: string }[]
    // Files in a zip backup are unpacked just after the world opens.
    await expect.poll(async () => ((await read('assets')) as { id: string }[]).length).toBe(1)
    const [s] = (await read('sessions')) as {
      present: string[]
      prep: { scenes: { placeId: string; pinId: string; presentIds: string[]; soundIds: string[]; revealIds: string[]; show: { entityId: string } }[]; trip: { mapId: string; toId: string; stops: { entityId?: string }[] } }
      lectern: { journey: { encounterTableId: string; toId: string }; rollCall: { to: string[]; answers: { entityId: string }[] }; combat: { combatants: { entityId: string; spot: { mapId: string } }[] } }
    }[]
    const sc = s.prep.scenes[0]
    expect(sc.placeId).toBe(id('The Inn'))
    expect(sc.presentIds).toEqual([id('The Innkeeper')])
    expect(sc.revealIds).toEqual([id('The Innkeeper')])
    expect(sc.show.entityId).toBe(id('The Inn'))
    expect(sc.soundIds).toEqual([sounds[0].id])
    expect(s.lectern.journey.encounterTableId).toBe(id('Road encounters'))
    // A journey and a trip planned on a map keep pointing at their place (and the trip at its map).
    expect(s.lectern.journey.toId).toBe(id('The Inn'))
    expect(s.prep.trip.toId).toBe(id('The Inn'))
    expect(s.prep.trip.stops[1].entityId).toBe(id('The Inn'))
    const [m] = (await read('maps')) as { id: string }[]
    expect(s.prep.trip.mapId).toBe(m.id)
    // A map's layers and its earlier pictures follow the map, and the picture its file; a chapter's notes follow the chapter and its session.
    expect(w.gmScreen.mapLayers).toEqual({ [m.id]: [{ name: 'Roads', off: true }] })
    expect(w.gmScreen.pictureLayers).toEqual({ [m.id]: [{ id: expect.any(String), name: 'Roof', imageId: ((await read('assets')) as { id: string }[])[0].id, off: true }] })
    expect(Object.keys(w.gmScreen.mapAges)).toEqual([m.id])
    expect(w.gmScreen.mapAges[m.id][0].imageId).toBe(((await read('assets')) as { id: string }[])[0].id)
    expect(w.gmScreen.storyNotes).toEqual({ [id('Find the sword')]: { session: ((await read('sessions')) as { id: string }[])[0].id, used: ['h:1'] } })
    // Who was there, and where a fighter stands on the battle map.
    expect(s.present).toEqual([id('Hero')])
    expect(s.lectern.combat.combatants[0].entityId).toBe(id('Hero'))
    expect(s.lectern.combat.combatants[0].spot.mapId).toBe(m.id)
    expect(s.lectern.rollCall.to).toEqual([id('Hero')])
    expect(s.lectern.rollCall.answers[0].entityId).toBe(id('Hero'))
    const [p] = (await read('pins')) as { id: string; note: string }[]
    const [picture] = (await read('assets')) as { id: string }[]
    expect(p.note).toBe(`![dot](asset:${picture.id})`)
    // The scene's place on the map: the pin got a new id too, and the scene must follow it.
    expect(sc.pinId).toBe(p.id)
  }

  const worldIds = async () => new Set((await readDatabase(page)).worlds.map((x) => x.id))
  const made: string[] = []
  try {
    await open(page, '/')
    const had = await worldIds()
    // Restore the backup…
    await page.locator('input[type=file]').first().setInputFiles({ name: 'test.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect.poll(async () => [...(await worldIds())].filter((x) => !had.has(x)).length).toBe(1)
    const first = [...(await worldIds())].find((x) => !had.has(x))!
    made.push(first)
    await check(first)

    // …back it up again, and restore that.
    await open(page, `/w/${first}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    await expect(toast(page)).toContainText('Backup downloaded')
    await open(page, '/')
    const before = await worldIds()
    await page.locator('input[type=file]').first().setInputFiles(await download.path())
    // A backup of a world still here asks first (SAFETY-12): a second world, as before.
    await page.getByRole('dialog').getByRole('button', { name: 'Keep both' }).click()
    await expect.poll(async () => [...(await worldIds())].filter((x) => !before.has(x)).length).toBe(1)
    const second = [...(await worldIds())].find((x) => !before.has(x))!
    made.push(second)
    await check(second)
  } finally {
    // The imported copies go again, every row of them.
    await page.evaluate(
      (ids) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const tables = ['worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'history']
            const tx = idb.transaction(tables, 'readwrite')
            for (const t of tables) {
              const all = tx.objectStore(t).getAll()
              all.onsuccess = () => {
                for (const r of all.result as { id: string; worldId?: string }[]) if (ids.includes(t === 'worlds' ? r.id : (r.worldId ?? ''))) tx.objectStore(t).delete(r.id)
              }
            }
            tx.oncomplete = () => {
              idb.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
      made,
    )
  }
})

test('a page that crashes offers its history, where an earlier version mends it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const good = pageRow(world.id, 'Data Test Broken', { body: 'All was well.' })
  const broken = { ...good, fields: 'not a list', updatedAt: Date.now() + 1 }
  await open(page, `${w}/locations`)
  await putBack(page, 'entities', [[good.id, broken]])
  await putBack(page, 'history', [[`test-v-${good.id}`, { id: `test-v-${good.id}`, entityId: good.id, worldId: world.id, at: Date.now() - 60_000, reason: 'edit', entity: good }]])
  try {
    await open(page, `${w}/p/${slugify(String(good.name))}`)
    await expect(page.locator('.error-screen')).toContainText('Something went wrong with this page')
    await page.getByRole('button', { name: 'Open this page’s history' }).click()
    await expect(page.getByRole('dialog', { name: 'History of Data Test Broken' })).toBeVisible()
  } finally {
    await forget(page, [good.id])
  }
})

test('typing in a session’s notes in Markdown writing keeps every letter and the caret’s place (DATASAFE-5)', async ({ page, world }) => {
  const s = world.session(1)
  await open(page, `/w/${world.slug}`)
  const was = await getRecord(page, 'sessions', s.id)
  try {
    await putBack(page, 'sessions', [[s.id, { ...was!, happened: 'START END' }]])
    await page.evaluate(() => localStorage.setItem('editor.mode', 'markdown'))
    await open(page, `/w/${world.slug}/s/${s.id}?tab=notes`)
    const card = page.locator('section.wrap-card').filter({ has: page.getByRole('heading', { name: /What happened/ }) })
    await card.getByRole('button', { name: /Edit/ }).click()
    const box = card.getByRole('textbox', { name: 'What happened', exact: true })
    await box.click()
    await box.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(6, 6))
    // In the middle of the text: the caret used to jump to the end after the first letter ("STARTm ENDiddle ").
    await page.keyboard.type('middle ', { delay: 15 })
    await expect(box).toHaveValue('START middle END')
    // And fast, at the end: 258 letters used to save as a handful.
    const fast = ' The quick brown fox jumps over the lazy dog, and every letter of it is kept, however fast it is typed at the table.'
    await box.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(16, 16))
    await page.keyboard.type(fast, { delay: 4 })
    await expect(box).toHaveValue(`START middle END${fast}`)
    await expect.poll(async () => (await getRecord(page, 'sessions', s.id))?.happened).toBe(`START middle END${fast}`)
  } finally {
    await page.evaluate(() => localStorage.removeItem('editor.mode'))
    await putBack(page, 'sessions', [[s.id, was]])
  }
})

test('when the browser won’t open the saved worlds, the app says so and that nothing is deleted, never “No worlds of your own yet” (DATASAFE-3)', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block' })
  try {
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    // The browser answers every attempt to open the saved data with a refusal, as a locked-down or damaged profile does.
    await context.addInitScript(() => {
      const fail = () => {
        const req: Record<string, unknown> = {}
        setTimeout(() => {
          req.error = new DOMException('The operation is insecure.', 'SecurityError')
          ;(req.onerror as ((e: unknown) => void) | undefined)?.({ target: req, preventDefault() {}, stopPropagation() {} })
        }, 10)
        return req
      }
      Object.defineProperty(IDBFactory.prototype, 'open', { value: fail })
    })
    const page = await context.newPage()
    await page.goto('/')
    const note = page.locator('.start-note')
    await expect(note).toContainText('couldn’t open the worlds saved on this device. They have not been deleted.', { timeout: 20_000 })
    await expect(note).toHaveAttribute('role', 'alert')
    await expect(note.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(note).toContainText('What the browser said')
    await page.waitForTimeout(1500)
    await expect(page.locator('body')).not.toContainText('No worlds of your own yet')
    await expect(page.getByRole('button', { name: /New world/ })).toHaveCount(0)
    // Nothing on it offers to clear, reset or delete anything.
    await expect(note).not.toContainText(/reset|clear|delete the/i)
  } finally {
    await context.close()
  }
})

test('a part of the app that can’t be fetched (after an update) says so, and not that the page is broken (CODE-4)', async ({ page, world }) => {
  // The map builder is fetched when first opened: its file is gone, as after a new version went out.
  await page.route(/\/assets\/MapBuilder-[^/]*\.js/, (route) => route.abort())
  await page.goto(`/w/${world.slug}/maps/${world.map('Cinderford').id}/draw`)
  const screen = page.locator('.error-screen')
  await expect(screen).toContainText('couldn’t be opened', { timeout: 20_000 })
  await expect(screen).toContainText('Reload fetches the new version')
  await expect(screen).toContainText('Your worlds are safe on this device')
  await expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible()
  await page.unroute(/\/assets\/MapBuilder-[^/]*\.js/)
})

test('a backup made by a newer version of the app is refused before anything is written, and says to update first (DATASAFE-11)', async ({ page }) => {
  const worlds = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const n = req.result.transaction('worlds').objectStore('worlds').count()
            n.onsuccess = () => (req.result.close(), done(n.result))
          }
        }),
    )
  await page.goto('/')
  await expect(page.getByText('Import backup…')).toBeVisible()
  const before = await worlds()
  // As a later app may write one: a number this one doesn't know, and things in it this one would misread.
  const later = { format: 'campaign-codex-world', version: 3, exportedAt: '2027-11-02T10:00:00Z', world: { id: 'later', name: 'From the future' }, chapters: [] }
  const zip = Buffer.from(zipSync({ 'world.json': strToU8(JSON.stringify(later)) }))
  for (const file of [
    { name: 'later.zip', mimeType: 'application/zip', buffer: zip },
    { name: 'later.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(later)) },
  ]) {
    await page.locator('label.button', { hasText: 'Import backup…' }).locator('input[type="file"]').setInputFiles(file)
    await expect(page.getByRole('alert')).toContainText('This file was made by a newer version of the Warded Atlas. Update first, then try again: reload this page. Nothing was changed.')
    await expect(page).toHaveURL(/\/$/)
  }
  expect(await worlds()).toBe(before)
})
