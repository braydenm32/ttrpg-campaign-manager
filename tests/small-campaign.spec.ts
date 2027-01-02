import { expect, open, setView, test } from './fixtures'
import { allText } from './lib/checks'
import { makePlayerCopy } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * The small improvements to a campaign's screens and the players' side (the owner's question 23): the
 * campaign page's order, a quest's own page, party loot, the keepsake, untitled sessions, the Player
 * switch, and a worldbuilding world read as its readers get it.
 */

const box = (page: import('@playwright/test').Page, text: string | RegExp) => page.locator('.undo-toast').filter({ hasText: text })
const row = (base: Row, id: string, more: Record<string, unknown>): Row => ({ ...base, id, summary: '', body: '', gmNotes: '', fields: [], aliases: [], gmTags: [], tags: [], relations: [], clocks: [], imageId: undefined, parentId: undefined, visibility: 'gm', createdAt: 1, updatedAt: 1, ...more }) as Row

test('the campaign page: the date comes before the list of sessions, ten quests with a way to all, and no title reads Untitled (SESSION-25, 40, 43)', async ({ page, world }) => {
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = await getRecord(page, 'sessions', s1.id)
  try {
    await patchRecord(page, 'sessions', s1.id, { title: '' })
    await open(page, `${w}/c/${world.dump.campaigns[0].id}`)
    const heads = page.locator('main h2')
    await expect(heads.filter({ hasText: 'All sessions' })).toBeVisible()
    const order = (await heads.allInnerTexts()).map((t) => t.toLowerCase())
    const at = (t: string) => order.findIndex((x) => x.includes(t))
    expect(at('next session')).toBeLessThan(at('find a date'))
    expect(at('find a date')).toBeLessThan(at('all sessions'))
    expect(at('all sessions')).toBeLessThan(at('open quests'))
    await expect(page.locator('.campaign-quests li')).toHaveCount(10)
    await expect(page.getByRole('link', { name: /^All quests \(\d+\)$/ })).toBeVisible()
    await expect(page.locator('main')).toContainText('Untitled session')
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

test('a quest’s own page: moved along, a step reworded and moved, and done offered once every step is ticked (CAMPAIGN-12)', async ({ page, world }) => {
  const base = world.dump.entities.find((e) => e.type === 'quest')! as unknown as Row
  const id = 'test-small-quest'
  const w = `/w/${world.slug}`
  await open(page, w)
  const quest = async () => (await getRecord(page, 'entities', id)) as Row & { objectives: { id: string; text: string; done: boolean }[]; questStatus?: string; tiedOffIn?: string }
  await putBack(page, 'entities', [
    [id, row(base, id, { name: 'ZZ Small quest', type: 'quest', visibility: 'players', questStatus: 'open', campaignId: undefined, tiedOffIn: undefined, rewards: [], objectives: [{ id: 'a', text: 'First step', done: false, known: true }, { id: 'b', text: 'Second step', done: false }] })],
  ])
  try {
    await open(page, `${w}/p/${id}`)
    const stage = page.getByRole('group', { name: 'Where this quest stands' })
    await stage.getByRole('button', { name: 'In play: ZZ Small quest' }).click()
    await expect.poll(async () => (await quest()).questStatus).toBe('active')
    await expect(stage).toContainText('In play')

    // A step's words, in place; Undo puts the old ones back.
    const steps = page.locator('.quest-objectives')
    // On a phone a step's buttons wait behind its “…”, beside the words, and take no row of their own.
    const more = steps.getByRole('button', { name: 'Show the buttons for this step' }).first()
    const phone = (page.viewportSize()?.width ?? 1280) <= 800
    const change = steps.getByRole('button', { name: 'Change this step' }).first()
    if (phone) {
      await expect(change).toBeHidden()
      const [words, dots] = [await steps.locator('.objective-list li label').first().boundingBox(), await more.boundingBox()]
      expect(Math.abs(words!.y + words!.height / 2 - (dots!.y + dots!.height / 2))).toBeLessThan(8)
      expect(dots!.width).toBeGreaterThanOrEqual(44)
      await more.click()
      await expect(steps.getByRole('button', { name: 'Hide the buttons for this step' })).toHaveAttribute('aria-expanded', 'true')
    } else await expect(more).toBeHidden()
    await change.click()
    await steps.getByLabel('Words of this step').fill('First step, reworded')
    await steps.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => (await quest()).objectives[0].text).toBe('First step, reworded')
    await box(page, 'Objective changed.').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await quest()).objectives[0].text).toBe('First step')

    // Words that name a hidden page, on a step players know: asked first, and kept as they were on a no.
    const hidden = world.dump.entities.find((e) => e.visibility === 'gm' && e.type === 'npc' && !e.template && e.name.length > 8)!
    await change.click()
    await steps.getByLabel('Words of this step').fill(`Find ${hidden.name}`)
    await steps.getByRole('button', { name: 'Save' }).click()
    const ask = page.getByRole('dialog')
    await expect(ask).toContainText(hidden.name)
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    expect((await quest()).objectives[0].text).toBe('First step')
    await steps.getByRole('button', { name: 'Move this step down' }).click()
    await expect.poll(async () => (await quest()).objectives.map((o) => o.id)).toEqual(['b', 'a'])
    await steps.getByRole('button', { name: 'Cancel' }).click()

    // Players know one step of two: with it ticked they aren't told “1 of 1 done” (PLAYERS-17).
    await patchRecord(page, 'entities', id, { objectives: [{ id: 'a', text: 'First step', done: true, known: true }, { id: 'b', text: 'ZZSECRETSTEP', done: false }] })
    await setView(page, world, 'player')
    await open(page, `${w}/p/${id}`)
    await expect(page.locator('.quest-objectives')).toContainText('First step')
    const theirs = await allText(page)
    expect(theirs).not.toContain('1 of 1')
    expect(theirs).not.toContain('ZZSECRETSTEP')
    await expect(page.getByRole('group', { name: 'Where this quest stands' })).toHaveCount(0)
    await setView(page, world, 'gm')

    await open(page, `${w}/p/${id}`)
    await expect(page.locator('.quest-all-done')).toHaveCount(0)
    await page.locator('.quest-objectives').getByRole('checkbox', { name: 'ZZSECRETSTEP' }).click()
    await expect(page.locator('.quest-all-done')).toContainText('All steps done. Mark the quest done?')
    await page.getByRole('button', { name: 'Mark it done' }).click()
    await expect.poll(async () => (await quest()).questStatus).toBe('done')
    await expect(page.locator('.quest-all-done')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Reopen: ZZ Small quest' })).toBeVisible()
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [[id, null]])
  }
})

test('party loot: part of a stack goes to someone and comes back, a used-up thing leaves the list, and players read no ×0 (CAMPAIGN-19)', async ({ page, world }) => {
  const base = world.dump.entities.find((e) => e.type === 'item')! as unknown as Row
  const id = 'test-small-lockets'
  const wren = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [[id, row(base, id, { name: 'ZZ Locket', type: 'item', visibility: 'players', heldBy: 'party', quantity: 12, gmNotes: 'ZZSECRET cursed' })]])
  type Held = Row & { name: string; heldBy?: string; quantity?: number; gmNotes: string; visibility: string }
  const lockets = () =>
    page.evaluate(
      () =>
        new Promise<unknown[]>((ok) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('entities').objectStore('entities').getAll()
            get.onsuccess = () => (req.result.close(), ok(get.result.filter((e: { name: string }) => e.name === 'ZZ Locket')))
          }
        }),
    ) as Promise<Held[]>
  const held = async () => (await lockets()).map((e) => `${e.heldBy === wren.id ? 'Borrin' : (e.heldBy ?? 'nobody')} ${e.quantity ?? 1}`).sort()
  try {
    await open(page, `/w/${world.slug}/loot`)
    const line = page.locator('.loot-list li', { hasText: 'ZZ Locket' })
    await line.getByRole('combobox', { name: 'Who carries ZZ Locket' }).selectOption({ label: 'Borrin Halt' })
    await line.getByLabel('How many ZZ Locket to move').fill('13')
    await expect(line.getByRole('button', { name: 'Move' })).toBeDisabled()
    await line.getByLabel('How many ZZ Locket to move').fill('5')
    await line.getByRole('button', { name: 'Move' }).click()
    await expect.poll(held).toEqual(['Borrin 5', 'party 7'])
    // What is GM only on it stays so on both.
    expect((await lockets()).map((e) => [e.gmNotes, e.visibility])).toEqual([['ZZSECRET cursed', 'players'], ['ZZSECRET cursed', 'players']])
    // Two more join the five, and Undo takes only those back.
    const stash = page.locator('section', { has: page.getByRole('heading', { name: 'Party stash' }) }).locator('li', { hasText: 'ZZ Locket' })
    await stash.getByRole('combobox', { name: 'Who carries ZZ Locket' }).selectOption({ label: 'Borrin Halt' })
    await stash.getByLabel('How many ZZ Locket to move').fill('2')
    await stash.getByRole('button', { name: 'Move' }).click()
    await expect.poll(held).toEqual(['Borrin 7', 'party 5'])
    await box(page, '2 of “ZZ Locket” are with Borrin Halt now.').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(held).toEqual(['Borrin 5', 'party 7'])

    // None left: players stop reading it, and Used up takes it off the GM's list too, its page kept.
    await stash.getByLabel('How many ZZ Locket', { exact: true }).fill('0')
    await stash.getByLabel('How many ZZ Locket', { exact: true }).press('Tab')
    await expect(stash.getByRole('button', { name: 'Used up' })).toBeVisible()
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/loot`)
    await expect(page.locator('main')).toContainText('×5')
    const theirs = await allText(page)
    expect(theirs).not.toContain('×0')
    expect(theirs).not.toContain('ZZSECRET')
    await setView(page, world, 'gm')
    await open(page, `/w/${world.slug}/loot`)
    await stash.getByRole('button', { name: 'Used up' }).click()
    await expect.poll(held).toEqual(['Borrin 5', 'nobody 0'])
    await box(page, 'is used up and off the list').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(held).toEqual(['Borrin 5', 'party 0'])
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', (await lockets()).map((e) => [e.id, null]))
  }
})

test('a world on this device alone: a thing is ready to show until a table screen is open, and again once it’s closed (SESSION-28)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const was = await getRecord(page, 'worlds', world.id)
  try {
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'test-small-up', kind: 'text', title: 'ZZ Letter', text: 'Come at once.', at: Date.now() } })
    await open(page, `/w/${world.slug}/quests`)
    const bar = page.locator('.showing-banner')
    await expect(bar).toContainText('Ready to show')
    const tv = await page.context().newPage()
    await open(tv, `/screen/${world.slug}`)
    await expect(tv.locator('body')).toContainText('Come at once.')
    await expect(bar).toContainText('Showing players')
    await tv.close()
    await expect(bar).toContainText('Ready to show')
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('taking coin the purse hasn’t got asks first (SESSION-44)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const was = await getRecord(page, 'worlds', world.id)
  const coin = async () => ((await getRecord(page, 'worlds', world.id))?.partyCoin as { amount: number }[])[0].amount
  try {
    await patchRecord(page, 'worlds', world.id, { partyCoin: [{ name: 'gold', amount: 3 }] })
    await open(page, `/w/${world.slug}/loot`)
    await page.getByRole('group', { name: 'How many coins each tap' }).getByRole('button', { name: '5', exact: true }).click()
    await page.getByRole('button', { name: 'Take 5 gold out' }).click()
    await expect(page.getByRole('dialog')).toContainText('only 3 gold')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    expect(await coin()).toBe(3)
    await page.getByRole('button', { name: 'Take 5 gold out' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Take them out' }).click()
    await expect.poll(coin).toBe(-2)
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('the keepsake says which played sessions it leaves out, names what their recaps give away, and reveals them there (CAMPAIGN-17)', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0].id
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const was = [await getRecord(page, 'campaigns', campaign), await getRecord(page, 'sessions', s1.id)]
  const hidden = world.dump.entities.find((e) => e.visibility === 'gm' && e.type === 'npc' && !e.template)!
  try {
    await patchRecord(page, 'campaigns', campaign, { status: 'finished', visibility: 'players' })
    await patchRecord(page, 'sessions', s1.id, { playedAt: 1, visibility: 'gm', recap: `They met [[${hidden.name}]].\n:::gm\nZZSECRET\n:::` })
    await open(page, `/w/${world.slug}/c/${campaign}`)
    const left = page.locator('.keepsake-left-out')
    await expect(left).toContainText('Session 1 is still GM only, so it isn’t in the book.')
    await left.getByRole('button', { name: 'Reveal it…' }).click()
    await expect(left).toContainText(`Players will see these names: ${hidden.name}`)
    expect((await getRecord(page, 'sessions', s1.id))?.visibility).toBe('gm')
    await left.getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.visibility).toBe('players')
    await expect(left).toHaveCount(0)
  } finally {
    await putBack(page, 'campaigns', [[campaign, was[0]]])
    await putBack(page, 'sessions', [[s1.id, was[1]]])
  }
})

test('Player, pressed on a screen players don’t have, opens on their Common Room; on a page it stays (JOURNEYS-19)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the switch sits in More on a phone, which players have')
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const person = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'players')!
  const foot = page.locator('.mode-switch')
  for (const at of [`${w}/s/${s1.id}?tab=prep`, `${w}/s/${s1.id}/lectern`, `${w}/settings`]) {
    await open(page, at)
    await foot.getByRole('button', { name: 'Player', exact: true }).click()
    await expect.poll(() => new URL(page.url()).pathname, at).toBe(w)
    await expect(page.locator('.common-room')).toBeVisible()
    await foot.getByRole('button', { name: 'GM', exact: true }).click()
    await expect(page.locator('.common-room')).toHaveCount(0)
  }
  await open(page, `${w}/p/${person.id}`)
  const path = new URL(page.url()).pathname
  await foot.getByRole('button', { name: 'Player', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-view-mode', 'player')
  expect(new URL(page.url()).pathname).toBe(path)
  await foot.getByRole('button', { name: 'GM', exact: true }).click()
})

test('“A reader” of a worldbuilding world is the plain wiki its public link gives: the same front page and menus, no table, and nothing Private (question 23)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = await getRecord(page, 'worlds', world.id)
  const base = world.dump.entities.find((e) => e.type === 'npc')! as unknown as Row
  const aMap = world.dump.maps[0] as unknown as Row
  const mapId = 'test-small-map'
  const ids = ['test-small-private', 'test-small-public', 'test-small-event']
  try {
    await patchRecord(page, 'worlds', world.id, { hideGame: true, safety: { lines: ['ZZSECRET spiders'], veils: [], notes: '' }, partyCoin: [{ name: 'gold', amount: 77 }] })
    await putBack(page, 'entities', [
      [ids[0], row(base, ids[0], { name: 'ZZSECRET Private person', type: 'npc' })],
      [ids[1], row(base, ids[1], { name: 'ZZ Public person', type: 'npc', visibility: 'players', gmNotes: 'ZZSECRET note', gmTags: ['zzsecret'], fields: [{ key: 'Owner', value: 'ZZSECRET detail', gm: true }], body: 'Open words.\n\n:::gm\nZZSECRET passage\n:::' })],
      [ids[2], row(base, ids[2], { name: 'ZZSECRET falls', type: 'event' })],
    ])
    await putBack(page, 'maps', [[mapId, { ...aMap, id: mapId, name: 'ZZSECRET map', visibility: 'gm' } as Row]])
    await setView(page, world, 'player')
    // The menus' lines, to compare with what the public link gives on the same device.
    const menus = async () => {
      await page.waitForTimeout(600)
      const links = device === 'phone' ? page.locator('.area-tabs a:visible, .bottom-bar a:visible') : page.locator('.sidebar nav a')
      // (the copy makePlayerCopy makes has no maps in it)
      return (await links.allTextContents()).map((t) => t.trim()).filter((t) => t !== 'Maps')
    }
    await open(page, w)
    await expect(page.locator('.wiki-home')).toBeVisible()
    await expect(page.locator('.common-room, .room-dice-foot')).toHaveCount(0)
    await expect(page.locator('.report-links')).toHaveCount(0)
    const mine = await menus()
    const seen = [await allText(page)]
    for (const at of ['/loot', '/safety', '/clocks', '/quests', '/npcs', '/everything', '/questions', '/maps', '/more', `/p/${ids[1]}`, `/p/${ids[0]}`, '/timeline']) {
      await open(page, w + at)
      seen.push(await allText(page))
      // (and nowhere in the page's own code, where a tip or a label would hide it)
      expect((await page.content()).toLowerCase(), at).not.toContain('zzsecret')
      if (at === '/loot') await expect(page.locator('main')).toContainText('for the players at the table')
      if (at === `/p/${ids[1]}`) await expect(page.locator('main')).toContainText('Open words.')
    }
    for (const text of seen) {
      expect(text).not.toContain('ZZSECRET')
      expect(text).not.toContain('77')
    }
    const copy = await makePlayerCopy(page, world, 'wiki')
    try {
      await patchRecord(page, 'worlds', copy.id, { hideGame: true })
      await open(page, `/w/${copy.id}`)
      await expect(page.locator('.wiki-home')).toBeVisible()
      expect(mine).toEqual(await menus())
      expect(mine.length).toBeGreaterThan(2)
    } finally {
      await copy.remove()
    }
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', ids.map((id) => [id, null]))
    await putBack(page, 'maps', [[mapId, null]])
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('with one player’s character of their own, Edit my character is the page’s button and Suggest an edit waits under More, its form in front (PLAYERS-10)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    const mine = ((await getRecord(page, 'worlds', copy.id)) as Row & { shared: { claims: { entityId: string }[] } }).shared.claims[0].entityId
    await open(page, `/w/${copy.id}/p/${mine}`)
    const actions = page.locator('.page-actions')
    await expect(actions.getByRole('button', { name: 'Edit my character' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit my character' })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Suggest an edit' })).toBeHidden()
    await actions.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Suggest an edit' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click()
    // Another page: a suggestion is all a player can make, so it is the button there.
    const other = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'players')!
    await open(page, `/w/${copy.id}/p/${other.id}@mtestcop`)
    await expect(page.locator('.page-actions').getByRole('button', { name: 'Suggest an edit' })).toBeVisible()
  } finally {
    await copy.remove()
  }
})
