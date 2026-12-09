import { expect, open, setView, test } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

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
