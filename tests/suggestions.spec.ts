import type { Browser, BrowserContext, Route } from '@playwright/test'
import { expect, here, open, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { getRecord } from './lib/records'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { PORT } from './lib/server'
import { liftFileId } from '../src/liftPins'
import { mergeSuggestion, withoutNewPictures } from '../src/suggestions'
import { addToPart, partsOf, partWords } from '../src/players/suggestParts'
import { readKind, withKind } from '../src/players/suggestKind'

/**
 * Players suggest an edit, or a new page (the server's side, page_suggestions and its functions in
 * supabase/migrations/20261202000000_page_suggestions.sql, needs the real cloud):
 *  - the change goes into the GM's page line by line: secret passages are never touched, and a line
 *    the GM changed since (or one in a passage) is left for the GM, not guessed at;
 *  - a player sends one from a page (what they saw and what they want) and from the Journal (a new
 *    page), and sees it waiting;
 *  - the GM reads it in the Inbox as red and green lines, takes it (the page changes, secrets kept;
 *    the answer goes once the Undo note does) or turns it down with a note, and a new page is made
 *    as the kind the GM picks.
 */

const toast = (page: Page) => page.locator('.undo-toast')

test('a suggested edit changes only the lines the player changed, never a secret passage', () => {
  const gm = ['The inn is old.', '', ':::gm', 'The innkeeper is a spy.', '', 'She reports to the Duke.', ':::', '', 'It has three rooms.', ':::for Wren', 'Wren knows the cellar.', ':::', 'The stew is cheap.'].join('\n')
  // What a player gets: no GM passage, and theirs marked ":::foryou".
  const seen = ['The inn is old.', '', '', 'It has three rooms.', ':::foryou', 'Wren knows the cellar.', ':::', 'The stew is cheap.'].join('\n')
  const sent = ['The inn is very old.', '', '', 'It has four rooms.', 'The ale is good.', ':::foryou', 'Wren knows the cellar.', ':::', 'The stew is cheap.', 'Sam was here.'].join('\n')
  const r = mergeSuggestion(gm, seen, sent)
  expect(r.missed).toEqual([])
  expect(r.applied).toBe(3)
  expect(r.text).toBe(
    ['The inn is very old.', '', ':::gm', 'The innkeeper is a spy.', '', 'She reports to the Duke.', ':::', '', 'It has four rooms.', 'The ale is good.', ':::for Wren', 'Wren knows the cellar.', ':::', 'The stew is cheap.', 'Sam was here.'].join('\n'),
  )
  // Taking out everything they saw leaves the GM's passages where they were.
  // (Their copy of Wren's passage isn't the GM's, so that part is handed back, not guessed at.)
  const cleared = mergeSuggestion(gm, seen, '')
  expect(cleared.text).toBe([':::gm', 'The innkeeper is a spy.', '', 'She reports to the Duke.', ':::', ':::for Wren', 'Wren knows the cellar.', ':::'].join('\n'))
  expect(cleared.missed).toEqual([expect.objectContaining({ removed: [':::foryou', 'Wren knows the cellar.', ':::'] })])
  // A line inside a passage, or one the GM has rewritten since, isn't changed: it's handed back.
  const inPassage = mergeSuggestion(gm, seen, seen.replace('Wren knows the cellar.', 'Wren hates the cellar.'))
  expect(inPassage.text).toBe(gm)
  expect(inPassage.missed).toEqual([expect.objectContaining({ removed: ['Wren knows the cellar.'], lines: ['Wren hates the cellar.'] })])
  const rewritten = mergeSuggestion(gm.replace('three rooms', 'five rooms'), seen, seen.replace('three rooms', 'four rooms'))
  expect(rewritten.applied).toBe(0)
  expect(rewritten.missed).toHaveLength(1)
  // A line the player saw that matches one hidden in a GM passage is never taken from the passage.
  expect(mergeSuggestion('Secret below.\n:::gm\nThe end.\n:::\nThe end.', 'Secret below.\nThe end.', 'Secret below.').text).toBe('Secret below.\n:::gm\nThe end.\n:::')
  // New words that land between the GM's blank line and the passage under it keep a blank line there (LIVE-10).
  expect(mergeSuggestion('The inn.\n\n:::gm\nZZSECRET\n:::', 'The inn.\n', 'The inn.\n\nThe ale is good.').text).toBe('The inn.\n\nThe ale is good.\n\n:::gm\nZZSECRET\n:::')
  // Nothing seen (a page with only secrets): new words go at the end.
  expect(mergeSuggestion(':::gm\nHidden.\n:::', '', 'Out in the open.').text).toBe(':::gm\nHidden.\n:::\nOut in the open.')
})

test('a suggestion never brings in a picture the page didn’t already have (a GM-only picture would go to everyone)', () => {
  const had = 'e0000000-0000-4000-8000-000000000001'
  const secret = 'e0000000-0000-4000-8000-0000000000ff'
  const base = `The inn.\n![sign](asset:${had})`
  const sent = `The inn.\n![sign](asset:${had})\n![map](asset:${secret})\nSee [the plan](asset:${secret.toUpperCase()}) and asset:${secret}.`
  expect(withoutNewPictures(sent, base)).toBe(`The inn.\n![sign](asset:${had})\n\nSee the plan and .`)
  // A page's text as the GM has it now is what counts (ReviewSuggestion): see the made-up one below.
  // A new page had nothing: every picture is left out.
  expect(withoutNewPictures(`![x](asset:${had})Hi`)).toBe('Hi')
})

test('plain words go in at the end of the part picked, never inside a passage; a new page’s kind rides on its first line (18b)', () => {
  const body = ['A gate town.', '', '## Look and voice', 'Tall, **grey**. Knows [[Ada|the widow]].', '', ':::foryou', '## Not a part', 'Only you.', ':::', '', '## Wants', 'Coin.', ''].join('\n')
  const parts = partsOf(body)
  expect(parts.map((p) => p.title)).toEqual(['', 'Look and voice', 'Wants'])
  expect(partWords(body, parts[1])).toBe('Tall, grey. Knows the widow.\n\nNot a part\nOnly you.')
  // At the end of “Look and voice”: after the passage that closes it, with a blank line either side.
  const added = addToPart(body, 'Ada said her husband kept a second tin.', parts[1])
  expect(added).toBe(['A gate town.', '', '## Look and voice', 'Tall, **grey**. Knows [[Ada|the widow]].', '', ':::foryou', '## Not a part', 'Only you.', ':::', '', 'Ada said her husband kept a second tin.', '', '## Wants', 'Coin.', ''].join('\n'))
  // The GM's review reads it as one line put in, and the merge puts it in the GM's page at that spot.
  const gm = body.replace(':::foryou', ':::for Wren').replace('A gate town.', 'A gate town.\n:::gm\nA spy runs it.\n:::')
  const merged = mergeSuggestion(gm, body, added)
  expect(merged.missed).toEqual([])
  expect(merged.text).toContain(':::\n\nAda said her husband kept a second tin.\n\n## Wants')
  // No part: the end of the page. A page with no headings is one part.
  expect(addToPart('Short.', 'More.')).toBe('Short.\n\nMore.')
  expect(partsOf('Just words.').map((p) => p.title)).toEqual([''])
  // A passage never closed: the words go at the very end rather than inside it.
  const unclosed = ['## A', ':::foryou', 'Secret', '## B', 'b'].join('\n')
  expect(addToPart(unclosed, 'x', partsOf(unclosed)[0])).toBe(`${unclosed}\n\nx`)
  // The kind of a new page.
  expect(withKind('Person', 'Sells bells.')).toBe('Kind of page: Person\nSells bells.')
  expect(withKind('', 'Sells bells.')).toBe('Sells bells.')
  expect(readKind('Kind of page: Place\nA bell.')).toEqual({ type: 'location', body: 'A bell.' })
  expect(readKind('Kind of page: Dragon\nA bell.')).toEqual({ body: 'Kind of page: Dragon\nA bell.' })
})

test('a joined player suggests an edit from a page, and a new page from the Journal', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone (the screens test opens these on a phone)')
  await offline(page)
  const sent: { wid: string; eid: string; suggestion: { name: string; summary: string; body: string; base?: { name: string; summary: string; body: string } } }[] = []
  const rows: Record<string, unknown>[] = []
  await page.route('**/rest/v1/rpc/suggest_page', async (route) => {
    const body = route.request().postDataJSON()
    sent.push(body)
    rows.unshift({ id: `s${rows.length + 1}`, user_id: 'u-sam', entity_id: body.eid, suggestion: body.suggestion, status: 'pending', gm_note: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    await route.fulfill({ status: 200, contentType: 'application/json', body: '"s"' })
  })
  await page.route('**/rest/v1/page_suggestions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }))
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const npc = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'players' && e.body && !e.body.includes(':::'))!
  const theirs = `${npc.id}@mtestcop`
  try {
    await open(page, `/w/${copy.id}/p/${theirs}`)
    await page.getByRole('button', { name: 'Suggest an edit' }).click()
    const dialog = page.getByRole('dialog', { name: `Suggest an edit to ${npc.name}` })
    // It opens on a plain box, not the page's text (18b, PLAYERS-2).
    const words = dialog.getByLabel('What should change or be added?')
    await expect(words).toBeVisible()
    await expect(dialog.getByLabel('The page')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Send to my GM' })).toBeDisabled()
    await words.fill('Ada said her husband kept a second tin.')
    await dialog.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(dialog).toHaveCount(0)
    expect(sent[0]).toMatchObject({ wid: 'testcopy', eid: theirs, suggestion: { name: npc.name, body: addToPart(npc.body, 'Ada said her husband kept a second tin.'), base: { name: npc.name, body: npc.body } } })
    sent.length = 0
    rows.length = 0
    // “Edit the page’s text itself” is the whole text, as before.
    await page.getByRole('button', { name: 'Suggest an edit' }).click()
    await dialog.getByRole('button', { name: 'Edit the page’s text itself' }).click()
    const text = dialog.getByLabel('The page')
    await expect(text).toHaveValue(npc.body)
    // Nothing changed yet: nothing to send.
    await expect(dialog.getByRole('button', { name: 'Send to my GM' })).toBeDisabled()
    await text.fill(`${npc.body}\nSam heard they owe the harbourmaster money.`)
    await dialog.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(dialog).toHaveCount(0)
    expect(sent[0]).toMatchObject({ wid: 'testcopy', eid: theirs, suggestion: { name: npc.name, body: `${npc.body}\nSam heard they owe the harbourmaster money.`, base: { name: npc.name, body: npc.body } } })
    await expect(page.locator('.my-suggestions')).toContainText(`Your edit to ${npc.name} is waiting for your GM.`)

    // The Journal lists it too, and suggests a page that isn't there yet.
    await open(page, `/w/${copy.id}?tab=journal`)
    const box = page.locator('#suggest')
    await expect(box.locator('.my-suggestions')).toContainText(npc.name)
    await box.getByRole('button', { name: 'Suggest a new page' }).click()
    const form = page.getByRole('dialog', { name: 'Suggest a new page' })
    await form.getByLabel('What is it?').selectOption('Thing')
    await form.getByLabel('Name').fill('The Drowned Bell')
    await form.getByLabel('About it').fill('A bell you can hear from the docks at low tide.')
    await form.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(form).toHaveCount(0)
    expect(sent[1]).toMatchObject({ wid: 'testcopy', eid: '', suggestion: { name: 'The Drowned Bell', body: 'Kind of page: Thing\nA bell you can hear from the docks at low tide.' } })
    expect(sent[1].suggestion.base).toBeUndefined()
    await expect(box.locator('.my-suggestions')).toContainText('Your new page, The Drowned Bell, waiting for your GM.')
  } finally {
    await copy.remove()
  }
})

/** A fresh browser profile at the test's screen size, refusing anything but the test server. */
async function freshContext(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

test.describe('the GM (a pretend cloud)', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext
  test.afterEach(async () => context?.close())

  test('the GM takes an edit (secrets kept), makes a suggested page and turns one down, each with Undo', async ({ browser, device }) => {
    context = await freshContext(browser, device)
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Salt Coast')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const worldRow = await page.evaluate(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('worlds').objectStore('worlds').getAll()
            get.onsuccess = () => resolve(get.result[0])
          }
        }),
    )
    const wid = worldRow.id as string
    state.worldId = wid
    const now = Date.now()
    const body = ['The inn is old.', '', ':::gm', 'The innkeeper is a spy.', ':::', '', 'It has three rooms.'].join('\n')
    const inn = { id: 'inn', worldId: wid, type: 'location', name: 'The Gull', summary: 'A harbour inn', body, gmNotes: 'Bar the cellar door.', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }
    await putRows(page, 'entities', [inn])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const sam = '00000000-0000-4000-8000-000000000001'
    state.world_members.push({ world_id: wid, user_id: sam, display_name: 'Sam', role: 'player', created_at: '2026-10-01T10:00:00Z' })
    const seen = ['The inn is old.', '', '', 'It has three rooms.'].join('\n')
    const rows: Record<string, unknown>[] = [
      { id: 's1', world_id: wid, user_id: sam, entity_id: 'inn', status: 'pending', gm_note: '', created_at: '2026-10-20T19:00:00Z', updated_at: '2026-10-20T19:00:00Z', suggestion: { name: 'The Gull', summary: 'A harbour inn', body: seen.replace('three rooms', 'four rooms'), base: { name: 'The Gull', summary: 'A harbour inn', body: seen } } },
      { id: 's2', world_id: wid, user_id: sam, entity_id: '', status: 'pending', gm_note: '', created_at: '2026-10-21T19:00:00Z', updated_at: '2026-10-21T19:00:00Z', suggestion: { name: 'The Drowned Bell', summary: 'Heard at low tide', body: 'Kind of page: Thing\nA bell under the harbour.' } },
      { id: 's3', world_id: wid, user_id: sam, entity_id: 'inn', status: 'pending', gm_note: '', created_at: '2026-10-22T19:00:00Z', updated_at: '2026-10-22T19:00:00Z', suggestion: { name: 'The Gull', summary: 'A pirate den', body: seen, base: { name: 'The Gull', summary: 'A harbour inn', body: seen } } },
    ]
    const answers: Record<string, unknown>[] = []
    let failNext = false
    await page.route('**/rest/v1/page_suggestions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }))
    await page.route('**/rest/v1/rpc/answer_suggestion', async (route: Route) => {
      if (failNext) {
        failNext = false
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Server hiccup' }) })
      }
      const a = route.request().postDataJSON()
      answers.push(a)
      rows.splice(rows.findIndex((r) => r.id === a.sid), 1)
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
    })

    await open(page, `${here(page).replace(/\/$/, '')}/questions`)
    const items = page.locator('.inbox-list .inbox-item')
    await expect(items).toHaveCount(3)
    expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))).toEqual(['edit', 'page', 'edit'])

    // An edit: just the changed line, red and green; taking it changes that line, secrets and GM notes kept.
    await items.first().getByRole('button', { name: 'Read it' }).click()
    const dialog = page.getByRole('dialog', { name: 'Sam’s edit to The Gull' })
    await expect(dialog.locator('.line-changes .line.del')).toHaveText(['−It has three rooms.'])
    await expect(dialog.locator('.line-changes .line.add')).toHaveText(['+It has four rooms.'])
    await dialog.getByLabel('A note for Sam (optional)').fill('Thanks!')
    await dialog.getByRole('button', { name: 'Take it and change the page' }).click()
    await expect(toast(page)).toContainText('The Gull changed as Sam suggested.')
    await expect.poll(async () => ((await getRecord(page, 'entities', 'inn')) as { body: string }).body).toBe(body.replace('three rooms', 'four rooms'))
    expect(((await getRecord(page, 'entities', 'inn')) as { gmNotes: string }).gmNotes).toBe('Bar the cellar door.')
    // Undo puts the page back, and nothing was sent.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', 'inn')) as { body: string }).body).toBe(body)
    await expect(items).toHaveCount(3)
    expect(answers).toEqual([])
    // Again, but the answer doesn't get through: the page has the change, and the suggestion comes back.
    failNext = true
    await items.first().getByRole('button', { name: 'Read it' }).click()
    await dialog.getByRole('button', { name: 'Take it and change the page' }).click()
    await toast(page).getByRole('button', { name: 'Close' }).click()
    await expect(toast(page)).toContainText('press Take again to send the answer')
    await expect(items).toHaveCount(3)
    // Taking it again only sends the answer: the line isn't changed a second time.
    await items.first().getByRole('button', { name: 'Read it' }).click()
    await expect(dialog).toContainText('You took this already')
    await dialog.getByRole('button', { name: 'Take it and change the page' }).click()
    await expect.poll(() => answers.length).toBe(1)
    expect(answers[0]).toMatchObject({ sid: 's1', accept: true })
    await expect.poll(async () => ((await getRecord(page, 'entities', 'inn')) as { body: string }).body).toBe(body.replace('three rooms', 'four rooms'))
    await expect(items).toHaveCount(2)

    // A new page, as the kind the GM picks.
    await items.first().getByRole('button', { name: 'Read it' }).click()
    const made = page.getByRole('dialog', { name: 'Sam’s new page' })
    // The kind the player said comes picked (18b, PLAYERS-16), and its line isn't part of the page.
    await expect(made.getByLabel('Kind of page')).toHaveValue('item')
    await expect(made).not.toContainText('Kind of page: Thing')
    await made.getByLabel('Kind of page').selectOption({ label: 'Place' })
    await made.getByRole('button', { name: 'Take it and make the page' }).click()
    await toast(page).getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => answers.length).toBe(2)
    const newId = String(answers[1].eid)
    expect(answers[1]).toMatchObject({ sid: 's2', accept: true })
    expect(await getRecord(page, 'entities', newId)).toMatchObject({ name: 'The Drowned Bell', type: 'location', visibility: 'players', summary: 'Heard at low tide', body: 'A bell under the harbour.' })

    // Turned down, with a note; the page isn't touched.
    await items.first().getByRole('button', { name: 'Read it' }).click()
    const third = page.getByRole('dialog', { name: 'Sam’s edit to The Gull' })
    await expect(third).toContainText('A pirate den')
    await third.getByLabel('A note for Sam (optional)').fill('Not yet, anyway.')
    await third.getByRole('button', { name: 'Turn down' }).click()
    await toast(page).getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => answers.length).toBe(3)
    expect(answers[2]).toMatchObject({ sid: 's3', accept: false, note: 'Not yet, anyway.' })
    expect(((await getRecord(page, 'entities', 'inn')) as { summary: string }).summary).toBe('A harbour inn')
    await expect(page.locator('.inbox-empty')).toBeVisible()
  })

  test('what the player’s app says it showed them is not believed: a picture it makes up is on no page the GM says yes to', async ({ browser, device }) => {
    test.skip(device !== 'laptop', 'the same on a phone')
    context = await freshContext(browser, device)
    const wid = '5f0e2f7a-1111-4222-8333-944455556688'
    const sam = '00000000-0000-4000-8000-000000000001'
    await fakeCloud(context, { worldId: wid, world_members: [{ world_id: wid, user_id: sam, display_name: 'Sam', role: 'player', created_at: '2026-10-01T10:00:00Z' }], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] })
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
    // The id of a map's picture with a layer lifted off can be worked out from the map's, which players have; and it has no fog on it.
    const pic = `![](asset:${liftFileId('5f0e2f7a-aaaa-4222-8333-000000000001', 1)})`
    const had = '![The sign](asset:e0000000-0000-4000-8000-000000000001)'
    const web = '![](https://example.com/track.png)'
    const body = `The mill is old.\n${had}\nAda runs it.`
    await putRows(page, 'worlds', [{ id: wid, name: 'The Salt Coast', description: '', createdAt: 1, updatedAt: 1, cloud: { enabled: true } }])
    await putRows(page, 'entities', [{ id: 'mill', worldId: wid, type: 'location', name: 'The Mill', summary: 'Old', body, gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1 }])
    const rows = [{ id: 's1', world_id: wid, user_id: sam, entity_id: 'mill', status: 'pending', gm_note: '', created_at: '2026-10-20T19:00:00Z', updated_at: '2026-10-20T19:00:00Z', suggestion: { name: 'The Mill', summary: `Old ${pic}`, body: `The mill is old.\nIt creaks. ${pic} ${web}\n${had}\nAda runs it.\n${pic}\n${web}`, base: { name: 'The Mill', summary: pic, body: `${body}\n${pic}\n${web}` } } }]
    await page.route('**/rest/v1/page_suggestions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }))
    await open(page, `/w/${wid}/questions`)
    await page.locator('.inbox-list .inbox-item').first().getByRole('button', { name: 'Read it' }).click()
    await page.getByRole('dialog', { name: 'Sam’s edit to The Mill' }).getByRole('button', { name: 'Take it and change the page' }).click()
    const now = async () => (await getRecord(page, 'entities', 'mill')) as { body: string; summary: string }
    await expect.poll(async () => (await now()).body).toContain('It creaks.')
    const got = await now()
    expect(got.body).toContain(had)
    expect(`${got.body}${got.summary}`).not.toContain(pic)
    expect([...`${got.body}${got.summary}`.matchAll(/asset:/g)]).toHaveLength(1)
    expect(got.body).not.toContain('![](https')
  })
})
