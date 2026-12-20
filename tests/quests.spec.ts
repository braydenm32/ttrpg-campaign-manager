import { expect, here, open, test, type Page } from './fixtures'
import { readDatabase } from './lib/world'
import { getRecord, putBack, type Row } from './lib/records'
import { asQuest, stageOf } from '../src/db'

/**
 * Quests and loose threads are one kind of page, Quests (December 2026): a stage (Hook, In play,
 * Done, Failed, Dropped) on every quest, and urgency and the sessions that raised and ended it too.
 * A loose thread saved by an older version (in the database already, in a backup, or from another
 * device) becomes a quest at the same stage before anything reads it. The GM's quests are a board,
 * the old threads board's address lands on it, and players keep their Leads.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

const thread = (worldId: string, name: string, extra: Record<string, unknown> = {}): Row => ({
  id: crypto.randomUUID(),
  worldId,
  type: 'thread',
  name,
  summary: '',
  body: '',
  gmNotes: '',
  visibility: 'gm',
  tags: [],
  fields: [],
  threadStatus: 'open',
  threadUrgency: 'normal',
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...extra,
})

const column = (page: Page, stage: string) => page.locator('.thread-column', { has: page.getByRole('heading', { name: new RegExp(`^${stage}`) }) })

test.describe('a loose thread becomes a quest (no browser)', () => {
  test('each stage maps across, and urgency and sessions stay', () => {
    const cases: [string | undefined, string][] = [
      [undefined, 'open'],
      ['open', 'open'],
      ['active', 'active'],
      ['resolved', 'done'],
      ['dropped', 'dropped'],
      ['nonsense', 'open'],
    ]
    for (const [was, now] of cases) {
      const e: Record<string, unknown> = { type: 'thread', threadStatus: was, threadUrgency: 'high', raisedIn: 's1', tiedOffIn: 's2' }
      expect(asQuest(e as never)).toBe(true)
      expect(e).toEqual({ type: 'quest', questStatus: now, threadUrgency: 'high', raisedIn: 's1', tiedOffIn: 's2' })
    }
    // A quest, or any other page, is left as it is.
    const q = { type: 'quest', questStatus: 'failed' }
    expect(asQuest(q)).toBe(false)
    expect(q).toEqual({ type: 'quest', questStatus: 'failed' })
  })

  test('a quest that still carries a thread’s stage takes it, and odd values do no harm', () => {
    // An older device moved a thread on after a newer one had made it a quest: sync puts the two together.
    const q: Record<string, unknown> = { type: 'quest', questStatus: 'open', threadStatus: 'resolved' }
    expect(asQuest(q as never)).toBe(true)
    expect(q).toEqual({ type: 'quest', questStatus: 'done' })
    const k: Record<string, unknown> = { type: 'quest', questStatus: 'active', threadStatus: 'constructor' }
    asQuest(k as never)
    expect(k).toEqual({ type: 'quest', questStatus: 'active' })
    const t: Record<string, unknown> = { type: 'thread', threadStatus: 'toString' }
    asQuest(t as never)
    expect(t).toEqual({ type: 'quest', questStatus: 'open' })
    expect(stageOf({ questStatus: 'constructor' as never })).toBe('open')
    expect(stageOf({ questStatus: 'failed' })).toBe('failed')
  })
})

test.describe('on a laptop', () => {
  test.skip(({ device }) => device === 'phone', 'The same on a phone; the board itself is checked by the screen tests.')

  test('threads already on the device are quests once the app opens, on the board at their stage', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, w)
    const rows = [thread(world.id, 'Test dangling thread', { threadUrgency: 'high' }), thread(world.id, 'Test tied-off thread', { threadStatus: 'resolved' })]
    await putBack(page, 'entities', rows.map((r) => [r.id, r]))
    try {
      // Opened again, the app turns them over before anything reads them.
      // (Filtered to the two: the example's long Hook column folds after 8 cards.)
      await open(page, `${w}/quests?closed=1&q=${encodeURIComponent('Test ')}`)
      await expect.poll(async () => (await getRecord(page, 'entities', rows[0].id))?.type).toBe('quest')
      const [a, b] = await Promise.all(rows.map((r) => getRecord(page, 'entities', r.id)))
      expect(a).toMatchObject({ type: 'quest', questStatus: 'open', threadUrgency: 'high' })
      expect(a).not.toHaveProperty('threadStatus')
      expect(b).toMatchObject({ type: 'quest', questStatus: 'done' })
      // On the board: a hook (marked pressing) and a done one.
      await expect(column(page, 'Hook').locator('.thread-name', { hasText: 'Test dangling thread' })).toContainText('Pressing:')
      await expect(column(page, 'Done').locator('.thread-name', { hasText: 'Test tied-off thread' })).toBeVisible()
      // No thread is left anywhere in the world.
      expect((await readDatabase(page)).entities.filter((e) => (e.type as string) === 'thread')).toEqual([])
    } finally {
      await putBack(page, 'entities', rows.map((r) => [r.id, null]))
    }
  })

  test('a thread written behind the app’s back (an older tab) reads as a quest, in lists and in Recently deleted', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/quests`)
    const live = thread(world.id, 'Test thread from an older tab', { threadStatus: 'active' })
    const gone = thread(world.id, 'Test deleted thread', { threadStatus: 'resolved' })
    const version = { id: crypto.randomUUID(), entityId: gone.id, worldId: world.id, at: Date.now(), reason: 'deleted', entity: gone }
    await putBack(page, 'entities', [[live.id, live]])
    await putBack(page, 'history', [[version.id, version]])
    // Moving inside the app (no reopening, so the pass when the database opens doesn't run).
    const go = (to: string) =>
      page.evaluate((to) => {
        history.pushState({}, '', to)
        dispatchEvent(new PopStateEvent('popstate'))
      }, to)
    try {
      await go(`${w}/settings?tab=data&at=deleted`)
      await expect(page.locator('.entity-list li', { hasText: 'Test deleted thread' })).toBeVisible()
      // Its own page opens as a quest in play (the lists hear of a write from another tab through Dexie,
      // which a write straight into the database here can't imitate).
      await go(`${w}/p/${live.id}`)
      await expect(page.getByRole('heading', { name: 'Test thread from an older tab' })).toBeVisible()
      await expect(page.locator('.kicker').first()).toContainText('Quest · In play')
      // Reading turned nothing over in the database: only a save does.
      expect((await getRecord(page, 'entities', live.id))?.type).toBe('thread')
    } finally {
      await putBack(page, 'entities', [[live.id, null]])
      await putBack(page, 'history', [[version.id, null]])
    }
  })

  test('a thread in a backup comes in as a quest', async ({ page }) => {
    const W = crypto.randomUUID()
    const now = Date.now()
    const t = thread(W, 'Who lit the beacon?', { threadStatus: 'active', threadUrgency: 'low' })
    const backup = {
      format: 'campaign-codex-world',
      version: 1,
      exportedAt: new Date().toISOString(),
      world: { id: W, name: 'Quest Test Import', description: '', system: 'System agnostic', createdAt: now, updatedAt: now },
      campaigns: [],
      entities: [t],
      maps: [],
      pins: [],
      sounds: [],
      boards: [],
      sessions: [],
      assets: [],
    }
    const worldIds = async () => new Set((await readDatabase(page)).worlds.map((x) => x.id))
    let made = ''
    try {
      await open(page, '/')
      const had = await worldIds()
      await page.locator('input[type=file]').first().setInputFiles({ name: 'test.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
      await expect.poll(async () => [...(await worldIds())].filter((x) => !had.has(x)).length).toBe(1)
      made = [...(await worldIds())].find((x) => !had.has(x))!
      const pages = (await readDatabase(page)).entities.filter((e) => e.worldId === made)
      expect(pages).toHaveLength(1)
      expect(pages[0]).toMatchObject({ type: 'quest', questStatus: 'active', threadUrgency: 'low', name: 'Who lit the beacon?' })
      expect(pages[0]).not.toHaveProperty('threadStatus')
    } finally {
      if (made)
        await page.evaluate(
          (id) =>
            new Promise<void>((resolve, reject) => {
              const req = indexedDB.open('ttrpg-campaign-manager')
              req.onerror = () => reject(req.error)
              req.onsuccess = () => {
                const idb = req.result
                const tx = idb.transaction(['worlds', 'entities', 'history'], 'readwrite')
                tx.objectStore('worlds').delete(id)
                const ents = tx.objectStore('entities')
                ents.getAll().onsuccess = (ev) => {
                  for (const e of (ev.target as IDBRequest<{ id: string; worldId: string }[]>).result) if (e.worldId === id) ents.delete(e.id)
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

  test('the board moves a quest along, records the session it ended in, and Undo puts it back', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/quests`)
    // A new hook from the board starts GM only, as a hook.
    await page.getByRole('textbox', { name: 'Quick hook' }).fill('Test hook from the board')
    await page.getByRole('button', { name: '+ Quick hook' }).click()
    const card = column(page, 'Hook').locator('.thread-card', { hasText: 'Test hook from the board' })
    await expect(card).toBeVisible()
    const id = (await readDatabase(page)).entities.find((e) => e.name === 'Test hook from the board')!.id
    try {
      await card.getByRole('button', { name: /In play/ }).click()
      await expect(column(page, 'In play').locator('.thread-card', { hasText: 'Test hook from the board' })).toBeVisible()
      await column(page, 'In play').locator('.thread-card', { hasText: 'Test hook from the board' }).getByRole('button', { name: /Failed/ }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', id))?.questStatus).toBe('failed')
      expect((await getRecord(page, 'entities', id))?.tiedOffIn).toBeTruthy()
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', id))?.questStatus).toBe('active')
      // The page's editor offers the five stages.
      await open(page, `${w}/p/${id}`)
      await expect(page.locator('.kicker').first()).toContainText('In play')
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
      const stage = page.locator('label', { hasText: 'Stage' }).locator('select')
      await expect(stage.locator('option')).toHaveText([/^Hook/, /^In play/, /^Done/, /^Failed/, /^Dropped/])
      // The table is a click away, and remembered in the address.
      await open(page, `${w}/quests`)
      await page.locator('.list-view').getByRole('link', { name: 'Table' }).click()
      await expect.poll(() => here(page)).toBe(`${w}/quests?view=table`)
      await page.locator('.list-view').getByRole('link', { name: 'Board' }).click()
      await expect(page.locator('.thread-board')).toBeVisible()
    } finally {
      await putBack(page, 'entities', [[id, null]])
    }
  })
})

test('the board: a long column folds after 8 with Show all (remembered), a quick hook lands on top lit up, and one Filter box also finds the pages a quest involves (CAMPAIGN-2, CAMPAIGN-18)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/quests`)
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('quests.unfolded.')).forEach((k) => localStorage.removeItem(k)))
  await open(page, `${w}/quests`)
  const hook = column(page, 'Hook')
  const total = Number(await hook.locator('h2 .count').textContent())
  expect(total).toBeGreaterThan(8)
  await expect(hook.locator('.thread-card')).toHaveCount(8)
  // On a phone the columns stack, and what is in play comes first.
  if (device === 'phone') {
    const top = async (stage: string) => (await column(page, stage).boundingBox())!.y
    expect(await top('In play')).toBeLessThan(await top('Hook'))
  }
  await hook.getByRole('button', { name: `Show all ${total}` }).click()
  await expect(hook.locator('.thread-card')).toHaveCount(total)
  await open(page, `${w}/quests`)
  await expect(hook.locator('.thread-card')).toHaveCount(total)
  await hook.getByRole('button', { name: 'Show fewer' }).click()
  await expect(hook.locator('.thread-card')).toHaveCount(8)

  // The one-line form is the Quick hook, beside "+ New quest"; the old second picker is gone.
  await expect(page.getByRole('button', { name: /\+ New quest/ })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Involving anyone or anywhere' })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Quick hook' }).fill('ZZ quick hook at the top')
  await page.getByRole('button', { name: '+ Quick hook' }).click()
  const first = hook.locator('.thread-card').first()
  await expect(first).toContainText('ZZ quick hook at the top')
  await expect(first).toContainText('Just added')
  await expect(hook.locator('.quest-just-added')).toHaveCount(1)
  await expect(hook.locator('.thread-card')).toHaveCount(8)
  const id = (await readDatabase(page)).entities.find((e) => e.name === 'ZZ quick hook at the top')!.id
  try {
    // "Filter…" finds a quest by the name of a page it involves, not only by its own words.
    const names = new Map(world.dump.entities.map((e) => [e.name.toLowerCase(), e]))
    const pick = world.dump.entities
      .filter((e) => e.type === 'quest' && !e.template)
      .flatMap((q) => [...`${q.summary}\n${q.body}`.matchAll(/\[\[([^\]|]+)/g)].map((m) => ({ q, name: m[1].trim() })))
      .find(({ q, name }) => names.has(name.toLowerCase()) && !q.name.toLowerCase().includes(name.toLowerCase()) && !q.summary.toLowerCase().includes(name.toLowerCase()))!
    expect(pick).toBeTruthy()
    await page.getByRole('searchbox', { name: /Filter/ }).fill(pick.name)
    await expect(page.locator('.thread-card', { hasText: pick.q.name }).first()).toBeVisible()
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})
