import { expect, open, setView, test, type Page } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { errorText } from '../src/errorWords'

/**
 * Small things for players (December 2026), on a laptop:
 *  - wants and hooks on a player character: the GM adds them, ticks “Players know” for some; a
 *    player (the GM previewing as one) reads only those, on the page and on Me, and the GM's own
 *    stay in gmScreen, never on the page record players are sent;
 *  - a “:::for” name two characters answer to gets a warning under the page's text;
 *  - in a joined player's copy: “Copy link” gives a link that opens the page there (by the GM's ids),
 *    parts of the world with nothing in them leave The World's tabs, and the old second writing box
 *    on a player's own character is gone (its words wait to be moved into the one that's left).
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

test('errors in plain words: the app’s own sentence as it is, the browser’s words behind a plain one, no connection said as such', () => {
  const away = 'No connection, so nothing was bought. Try again in a moment.'
  // A failed buy with the connection down (supabase-js hands back the browser's words).
  expect(errorText('Couldn’t buy it. Try again in a moment.', new Error('TypeError: Failed to fetch'), away)).toBe(`${away} (Details: Error: TypeError: Failed to fetch)`)
  expect(errorText('Couldn’t buy it. Try again in a moment.', new TypeError('Failed to fetch'), away)).toBe(`${away} (Details: TypeError: Failed to fetch)`)
  // The server's own refusal is shown as it says it.
  expect(errorText('Couldn’t buy it.', new Error('The price changed since you looked. Have another look.'))).toBe('The price changed since you looked. Have another look.')
  // A browser's refusal to play is never the whole message.
  const played = errorText('That sound couldn’t play. Tap it again.', new DOMException('play() failed because the user didn’t interact with the document first.', 'NotAllowedError'))
  expect(played.startsWith('That sound couldn’t play. Tap it again. (Details: NotAllowedError:')).toBe(true)
})

test('wants and hooks: the GM keeps their own, players read only the ones they know', async ({ page, world }) => {
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Borrin Halt')}`)
  const before = (await getRecord(page, 'entities', borrin.id))!
  const worldBefore = (await getRecord(page, 'worlds', world.id))!
  try {
    const box = page.locator('.wants-box')
    await expect(box).toContainText('Wants and hooks')
    await box.getByLabel('A new want or hook').fill('Pay back the boss of the Gutters')
    await box.getByLabel('Players know').last().check()
    await box.getByRole('button', { name: 'Add' }).click()
    await expect(box.locator('.wants-list')).toContainText('Pay back the boss of the Gutters')
    await box.getByLabel('A new want or hook').fill('His sister is alive and working for the cult')
    await box.getByLabel('Players know').last().uncheck()
    await box.getByRole('button', { name: 'Add' }).click()
    await expect(box.locator('.wants-list li')).toHaveCount(2)

    // Where each is kept: the known one on the page (it goes to players), the GM's own in gmScreen.
    await expect.poll(async () => JSON.stringify((await getRecord(page, 'entities', borrin.id))?.hooks ?? [])).toContain('Pay back the boss')
    const kept = (await getRecord(page, 'entities', borrin.id)) as Row & { hooks?: { text: string }[] }
    expect(JSON.stringify(kept.hooks)).not.toContain('sister')
    const w = (await getRecord(page, 'worlds', world.id)) as Row & { gmScreen?: { hooks?: Record<string, { text: string }[]> } }
    expect(JSON.stringify(w.gmScreen?.hooks?.[borrin.id])).toContain('sister')

    // A player reads the one they know, on the page and on Me.
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Borrin Halt')}`)
    await expect(page.locator('.wants-box')).toContainText('Pay back the boss of the Gutters')
    await expect(page.locator('body')).not.toContainText('sister is alive')
    await open(page, `/w/${world.slug}?tab=me`)
    await page.locator('.preview-as select').selectOption({ label: 'Borrin Halt' })
    await expect(page.locator('.room-wants')).toContainText('Pay back the boss of the Gutters')
    await expect(page.locator('body')).not.toContainText('sister is alive')
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [[borrin.id, before]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a “:::for” name that two characters answer to is pointed out', async ({ page, world }) => {
  const borrin = world.page('Borrin Halt')
  const other = world.dump.entities.find((e) => e.type === 'pc' && e.id !== borrin.id && !e.template)!
  const shown = world.playerPages.find((e) => e.type === 'location')!
  await open(page, `/w/${world.slug}`)
  const otherBefore = (await getRecord(page, 'entities', other.id))!
  const shownBefore = (await getRecord(page, 'entities', shown.id))!
  try {
    await patchRecord(page, 'entities', other.id, { name: 'Borrin Ashdown' })
    await patchRecord(page, 'entities', shown.id, { body: `${shownBefore.body}\n\n:::for Borrin\nYou know this door.\n:::` })
    await open(page, `/w/${world.slug}/p/${shown.id}?edit=1`)
    await expect(page.getByText('“Borrin” in a passage for some players matches')).toBeVisible()
    await expect(page.getByText('“Borrin” in a passage for some players matches')).toContainText('Borrin Ashdown')
    // The full name keeps it to one: no warning.
    await patchRecord(page, 'entities', shown.id, { body: `${shownBefore.body}\n\n:::for Borrin Halt\nYou know this door.\n:::` })
    await open(page, `/w/${world.slug}/p/${shown.id}?edit=1`)
    await expect(page.locator('.text-field').first()).toBeVisible()
    await expect(page.getByText('in a passage for some players matches')).toHaveCount(0)
  } finally {
    await putBack(page, 'entities', [
      [other.id, otherBefore],
      [shown.id, shownBefore],
    ])
  }
})

test('in a joined player’s copy: a link to copy, no empty parts of the world, one writing box', async ({ page, world }) => {
  await offline(page)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    // The copy's own character, with words in the old second box.
    const w = (await getRecord(page, 'worlds', copy.id)) as Row & { shared: { claims: { entityId: string; notes: string }[] } }
    const mine = w.shared.claims[0].entityId
    await patchRecord(page, 'worlds', copy.id, { shared: { ...w.shared, claims: [{ ...w.shared.claims[0], notes: 'Owes Varra a drink.' }] } })
    await open(page, `/w/${copy.id}/p/${mine}`)
    await expect(page.getByText('Your notes from the old second box')).toBeVisible()
    await expect(page.getByText('Owes Varra a drink.')).toBeVisible()
    await expect(page.getByRole('button', { name: /Move into “About/ })).toBeVisible()
    await expect(page.getByText('Your notes (your GM and the table can read these)')).toHaveCount(0)

    // "Copy link" gives the GM's ids, and the link opens the same page in this copy.
    const shown = world.playerPages.find((e) => e.type === 'npc')!
    await open(page, `/w/${copy.id}/p/${shown.id}@mtestcop`)
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('button', { name: 'Copy link', exact: true }).click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    expect(link).toContain(`/w/testcopy/p/${shown.id}`)
    expect(link).not.toContain('@mtestcop')
    // The world part finds this copy. (A real copy of a world with the id "testcopy" would end its ids
    // in "@mtestcopy"; this pretend one ends them in "@mtestcop", so the tail goes on by hand here.
    // small.spec.ts checks a GM's page id opening in a copy whose tail matches.)
    await open(page, `${new URL(link).pathname}@mtestcop`)
    await expect(page.getByRole('heading', { name: shown.name, level: 1 })).toBeVisible()

    // A part of the world with nothing in it leaves the tabs (Legends, with no lore or gods revealed).
    const lore = world.playerPages.filter((e) => e.type === 'lore' || e.type === 'deity').map((e) => `${e.id}@mtestcop`)
    const kept = await Promise.all(lore.map(async (id) => [id, await getRecord(page, 'entities', id)] as [string, Row | undefined]))
    await open(page, `/w/${copy.id}/maps`)
    await expect(page.locator('.area-tabs')).toContainText('Legends')
    await putBack(page, 'entities', lore.map((id) => [id, null] as [string, null]))
    try {
      // The app reads the database afresh when the page opens again.
      await open(page, `/w/${copy.id}/maps`)
      await expect(page.locator('.area-tabs')).not.toContainText('Legends')
      await expect(page.locator('.area-tabs')).toContainText('Maps')
    } finally {
      await putBack(page, 'entities', kept)
    }
  } finally {
    await copy.remove()
  }
})

/** A signed-in player (Sam) and a pretend server that answers only what these tests ask, and says what it was asked. */
async function pretendServer(page: Page) {
  const sam = {
    id: '00000000-0000-4000-8000-0000000000b2',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'sam@example.com',
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
  }
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: sam.id, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`,
    token_type: 'bearer',
    expires_in: 86400,
    expires_at: exp,
    refresh_token: 'refresh',
    user: sam,
  }
  await page.addInitScript((value) => localStorage.setItem('sb-ysrxumagiiaoihlhofqt-auth-token', value), JSON.stringify(session))
  const asked: { what: string; body: unknown }[] = []
  const answers: Record<string, unknown> = {}
  await page.context().routeWebSocket(/supabase\.co/, (ws) => ws.close())
  await page.route('https://ysrxumagiiaoihlhofqt.supabase.co/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })
    if (path.startsWith('/auth/v1/user')) return json(sam)
    if (path.startsWith('/auth/v1/')) return json(session)
    if (path.includes('/realtime/v1/api/broadcast')) {
      asked.push({ what: 'signal', body: req.postDataJSON() })
      return route.fulfill({ status: 202, body: '' })
    }
    if (path.startsWith('/storage/v1/object/assets/') && req.method() === 'POST') {
      asked.push({
        what: `upload ${path.slice('/storage/v1/object/assets/'.length)}`,
        body: null,
      })
      return json({ Key: path })
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const fn = path.slice('/rest/v1/rpc/'.length)
      asked.push({ what: fn, body: req.postDataJSON() })
      if (fn in answers) return json(answers[fn])
      return json({ message: 'Not here in this test', code: 'TEST' }, 400)
    }
    if (req.method() === 'GET') return json([])
    return route.fulfill({ status: 204, body: '' })
  })
  return { asked, answers, sam }
}

test('in a joined player’s copy: buy in an open shop, add your own want, send a new character with a picture', async ({ page, world }) => {
  test.setTimeout(120_000)
  await offline(page)
  const server = await pretendServer(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const shop = world.dump.entities.find((e) => e.type === 'shop' && e.visibility === 'players')!
  const shopHere = `${shop.id}@mtestcop`
  const item = 'buy-test-lantern@mtestcop'
  try {
    // The GM opened the shop for buying; the party has 12 gp.
    await patchRecord(page, 'entities', shopHere, { shopOpen: true })
    await patchRecord(page, 'worlds', copy.id, {
      partyCoin: [{ name: 'gp', amount: 12 }],
    })
    await putBack(page, 'entities', [
      [
        item,
        {
          id: item,
          worldId: copy.id,
          type: 'item',
          name: 'Test Lantern',
          summary: '',
          body: '',
          gmNotes: '',
          visibility: 'players',
          tags: [],
          fields: [{ key: 'Price', value: '5 gp' }],
          heldBy: shopHere,
          createdAt: 1,
          updatedAt: 1,
        } as Row,
      ],
    ])
    server.answers.buy_item = {
      ok: true,
      id: 'buy-test-lantern',
      name: 'Test Lantern',
      amount: 5,
      coin: 'gp',
      left: 7,
    }
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    const stock = page.locator('#page-stock')
    await expect(stock).toContainText('The party’s purse: 12 gp')
    await expect(stock.getByRole('button', { name: 'I’d like Test Lantern' })).toHaveCount(0)
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByRole('button', { name: 'Buy for 5 gp' }).click()
    await expect(page.getByText('You bought “Test Lantern” for 5 gp. It’s in the party’s stash; the purse has 7 gp left.')).toBeVisible()
    // The price as the player saw it goes with it, so a price the GM just changed stops the sale on the server.
    expect(server.asked.find((a) => a.what === 'buy_item')?.body).toEqual({
      wid: 'testcopy',
      eid: item,
      price: '5 gp',
      // What the app read in the price, so a server that reads something else sells nothing (CODE-8).
      reading: [{ amount: 5, coin: 'gp' }],
    })
    await expect.poll(() => server.asked.filter((a) => a.what === 'signal').map((a) => JSON.stringify(a.body))).toContainEqual(expect.stringContaining('"kind":"bought"'))
    // It names the shop's own item, which the GM's device has already, so the GM's note can say what was bought (LIVE-10).
    expect(server.asked.filter((a) => a.what === 'signal').map((a) => JSON.stringify(a.body)).find((b) => b.includes('"kind":"bought"'))).toContain(item)
    // A refusal from the server is shown as it says it.
    delete server.answers.buy_item
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByRole('button', { name: 'Buy for 5 gp' }).click()
    await expect(stock).toContainText('Not here in this test')
    // An open shop shows a player its stock first (18c); several at once is the server's buy made once for
    // each, stopping at the first refusal and saying how many were bought.
    await expect(page.locator('.entity-main > :first-child')).toHaveId('page-stock')
    await patchRecord(page, 'entities', item, { quantity: 3 })
    let bought = 0
    await page.route('**/rest/v1/rpc/buy_item', (route) =>
      ++bought <= 2
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 'buy-test-lantern', name: 'Test Lantern', amount: 5, coin: 'gp', left: 12 - 5 * bought }) })
        : route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'The party’s purse is too light for that.', code: 'P0001' }) }),
    )
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByLabel('How many').fill('3')
    // More than the purse can pay for says so before anything is bought (PLAYERS-15).
    await expect(stock.locator('.buy-short')).toHaveText('The purse has 12 gp, enough for 2.')
    await expect(stock.getByRole('button', { name: 'Buy 3 for 15 gp' })).toBeDisabled()
    await patchRecord(page, 'worlds', copy.id, { partyCoin: [{ name: 'gp', amount: 20 }] })
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByLabel('How many').fill('3')
    await expect(stock.locator('.buy-short')).toHaveCount(0)
    await stock.getByRole('button', { name: 'Buy 3 for 15 gp' }).click()
    await expect(page.getByText('You bought 2 of “Test Lantern” for 10 gp.')).toBeVisible()
    await expect(stock).toContainText('Bought 2 of 3, then: The party’s purse is too light for that.')
    expect(bought).toBe(3)
    await page.unroute('**/rest/v1/rpc/buy_item')

    // The player adds a want of their own to the character they play.
    const w = (await getRecord(page, 'worlds', copy.id)) as Row & {
      shared: { claims: { entityId: string }[] }
    }
    const mine = w.shared.claims[0].entityId
    server.answers.set_my_hooks = { ok: true }
    // (the example's characters may already have wants players know: Varra does)
    const already = (((await getRecord(page, 'entities', mine)) as Row & { hooks?: { text: string }[] }).hooks ?? []) as { text: string }[]
    await open(page, `/w/${copy.id}/p/${mine}`)
    const box = page.locator('.wants-box')
    await box.getByLabel('A new want or hook').fill('Find the smuggler who saved me')
    await box.getByRole('button', { name: 'Add' }).click()
    await expect(box.getByLabel('A new want or hook')).toHaveValue('')
    const sent = server.asked.find((a) => a.what === 'set_my_hooks')?.body as {
      eid: string
      hooks: { text: string; done?: boolean }[]
      seen: unknown[]
    }
    expect(sent.eid).toBe(mine)
    expect(sent.hooks.map((h) => h.text)).toEqual([...already.map((h) => h.text), 'Find the smuggler who saved me'])
    expect(sent.seen).toEqual(already)
    // The GM changed them meanwhile: nothing saved, and the player is told.
    server.answers.set_my_hooks = { ok: false, now: [] }
    await box.getByLabel('A new want or hook').fill('Another one')
    await box.getByRole('button', { name: 'Add' }).click()
    await expect(box).toContainText('Your GM changed these a moment ago')
    await expect(box.getByLabel('A new want or hook')).toHaveValue('Another one')

    // A new character, with a picture: it goes up first, under a name only Sam can use, and the request names it.
    // The server's tag stands in for Sam's account number, which would go wherever the picture goes (LIVE-8).
    const tag = '7a1c0d52-9e4b-4c1f-8a55-3f2b1c0d9e8f'
    server.answers.my_portrait_tag = tag
    server.answers.request_character = 'r-new'
    await open(page, `/w/${copy.id}?tab=me`)
    await page.getByRole('button', { name: 'Make a new character' }).first().click()
    const form = page.locator('.new-character')
    await form.getByLabel('Name').fill('Pell Marsh')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
    await form.getByLabel('Picture of your new character').setInputFiles({ name: 'pell.png', mimeType: 'image/png', buffer: png })
    await expect(form.getByRole('img', { name: 'Picture of Pell Marsh' })).toBeVisible()
    await form.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(form).toHaveCount(0)
    const upload = server.asked.find((a) => a.what.startsWith('upload '))!.what
    expect(upload).toMatch(new RegExp(`^upload testcopy/portrait-${tag}-[0-9a-f-]{36}$`))
    expect(upload).not.toContain(server.sam.id)
    const request = server.asked.find((a) => a.what === 'request_character')?.body as { wid: string; sheet: { name: string; portrait?: string } }
    expect(request.sheet.name).toBe('Pell Marsh')
    expect(`upload testcopy/${request.sheet.portrait}`).toBe(upload)

    // A server that gives no tags yet takes only the account number, as before.
    delete server.answers.my_portrait_tag
    server.asked.length = 0
    await open(page, `/w/${copy.id}?tab=me`)
    await page.getByRole('button', { name: 'Make a new character' }).first().click()
    await form.getByLabel('Name').fill('Odo Marsh')
    await form.getByLabel('Picture of your new character').setInputFiles({ name: 'odo.png', mimeType: 'image/png', buffer: png })
    await form.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(form).toHaveCount(0)
    expect(server.asked.find((a) => a.what.startsWith('upload '))!.what).toMatch(new RegExp(`^upload testcopy/portrait-${server.sam.id}-[0-9a-f-]{36}$`))
  } finally {
    await putBack(page, 'entities', [[item, null]])
    await copy.remove()
  }
})

test('in a joined player’s copy: a price is paid as it reads, two coins too, and never through a server that reads it another way', async ({ page, world }) => {
  test.setTimeout(120_000)
  await offline(page)
  const server = await pretendServer(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const shopHere = `${world.dump.entities.find((e) => e.type === 'shop' && e.visibility === 'players')!.id}@mtestcop`
  const item = 'buy-test-lantern@mtestcop'
  const stock = page.locator('#page-stock')
  try {
    await patchRecord(page, 'entities', shopHere, { shopOpen: true })
    await patchRecord(page, 'worlds', copy.id, { partyCoin: [{ name: 'gp', amount: 12 }, { name: 'sp', amount: 8 }] })
    await putBack(page, 'entities', [
      [item, { id: item, worldId: copy.id, type: 'item', name: 'Test Lantern', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'Price', value: '5 gp' }], heldBy: shopHere, createdAt: 1, updatedAt: 1 } as Row],
    ])
    // A server from before prices were read this way doesn't know the call: asked the old way, for a price both read the same.
    const calls: Record<string, unknown>[] = []
    await page.route('**/rest/v1/rpc/buy_item', (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>
      calls.push(body)
      return 'reading' in body
        ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.buy_item(eid, price, reading, wid) in the schema cache' }) })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 'buy-test-lantern', name: 'Test Lantern', amount: 5, coin: 'gp', left: 7 }) })
    })
    await patchRecord(page, 'entities', item, { quantity: 1 })
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByRole('button', { name: 'Buy for 5 gp' }).click()
    await expect(page.getByText('You bought “Test Lantern” for 5 gp.')).toBeVisible()
    expect(calls.map((c) => Object.keys(c).sort())).toEqual([['eid', 'price', 'reading', 'wid'], ['eid', 'price', 'wid']])
    // “2,5 gp” was 25 gp to that server, and “1 gp 5 sp” only 1 gp: it is never asked for those.
    for (const [price, words] of [
      ['2,5 gp', '2.5 gp'],
      ['1 gp 5 sp', '1 gp, 5 sp'],
    ]) {
      calls.length = 0
      await patchRecord(page, 'entities', item, { fields: [{ key: 'Price', value: price }] })
      await open(page, `/w/${copy.id}/p/${shopHere}`)
      await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
      await stock.getByRole('button', { name: `Buy for ${words}` }).click()
      await expect(stock).toContainText('A price written like this can’t be bought here yet. Ask your GM for it instead.')
      expect(calls.map((c) => 'reading' in c), price).toEqual([true])
    }
    await page.unroute('**/rest/v1/rpc/buy_item')
    // Two coins on a server that reads them: both leave the purse, and the note says so.
    server.answers.buy_item = {
      ok: true, id: 'buy-test-lantern', name: 'Test Lantern', amount: 1, coin: 'gp', left: 11,
      paid: [{ amount: 1, coin: 'gp', left: 11 }, { amount: 5, coin: 'sp', left: 3 }],
    }
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    await stock.getByRole('button', { name: 'Buy Test Lantern' }).click()
    await stock.getByRole('button', { name: 'Buy for 1 gp, 5 sp' }).click()
    await expect(page.getByText('You bought “Test Lantern” for 1 gp, 5 sp. It’s in the party’s stash; the purse has 11 gp, 3 sp left.')).toBeVisible()
    // A price that could be read two ways has no Buy: the player asks for it instead.
    await patchRecord(page, 'entities', item, { fields: [{ key: 'Price', value: '5 gp or 60 sp' }] })
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    await expect(stock).toContainText('5 gp or 60 sp')
    await expect(stock.getByRole('button', { name: 'Buy Test Lantern' })).toHaveCount(0)
    await expect(stock.getByRole('button', { name: 'I’d like Test Lantern' })).toBeVisible()
  } finally {
    await putBack(page, 'entities', [[item, null]])
    await copy.remove()
  }
})

test('the GM opens a shop for buying', async ({ page, world }) => {
  const shop = world.dump.entities.find((e) => e.type === 'shop' && e.visibility === 'players')!
  const item = 'open-shop-test-item'
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'entities', shop.id))!
  try {
    await putBack(page, 'entities', [
      [
        item,
        {
          id: item,
          worldId: world.id,
          type: 'item',
          name: 'Test Rope',
          summary: '',
          body: '',
          gmNotes: '',
          visibility: 'players',
          tags: [],
          fields: [{ key: 'Price', value: '1 gp' }],
          heldBy: shop.id,
          createdAt: 1,
          updatedAt: 1,
        } as Row,
      ],
    ])
    await open(page, `/w/${world.slug}/p/${shop.id}`)
    const stock = page.locator('#page-stock')
    await stock.getByLabel('Players can buy here').click()
    await expect.poll(async () => (await getRecord(page, 'entities', shop.id))?.shopOpen).toBe(true)
    await expect(stock.getByLabel('Players can buy here')).toBeChecked()
    await stock.getByLabel('Players can buy here').click()
    await expect(stock.getByLabel('Players can buy here')).not.toBeChecked()
    await expect.poll(async () => (await getRecord(page, 'entities', shop.id))?.shopOpen).toBeUndefined()
  } finally {
    await putBack(page, 'entities', [
      [item, null],
      [shop.id, before],
    ])
  }
})
