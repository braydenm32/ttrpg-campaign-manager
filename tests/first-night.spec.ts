import type { Browser } from '@playwright/test'
import { expect, open, test, type Device, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { readDatabase } from './lib/world'
import { PORT } from './lib/server'
import { leaveFirstGame } from './lib/firstGame'

/**
 * The first night (the owner's answer 12b, JOURNEYS-1, -10 and -15; 16d), on a laptop. Pages and maps
 * still start GM only, but a campaign made in its box and the player characters a GM makes by hand
 * start visible to players; the campaign page's empty party is a box that makes the player characters
 * in one go, with Undo; Getting started's reveal step opens “What players will see”, which counts what
 * players get now and reveals a starter set of every kind in one review, with one Undo. In the example
 * world: a revealed session whose campaign is still GM only says so on its page and in Wrap up, and
 * offers to reveal the campaign there. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same boxes on a phone')

/** A fresh browser profile at the test's screen size, refusing anything but the test server. */
async function freshContext(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

const toast = (page: Page) => page.locator('.undo-toast')

test('a new game world: the campaign and the player characters start visible, the party goes in in one go, and a starter set is revealed in one pass', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('First Night World')
    await page.getByLabel(/Running a game in it/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await leaveFirstGame(page)
    // The campaign box says plainly what players get of it.
    const box = page.getByRole('dialog', { name: 'New campaign' })
    await expect(box).toContainText('Players can see the campaign’s name straight away. Its sessions and pages start GM only')
    await box.getByLabel('Name').fill('The Friday Game')
    await box.getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)
    const w = new URL(page.url()).pathname.split('/c/')[0]
    let db = await readDatabase(page)
    const campaign = db.campaigns.find((c) => c.name === 'The Friday Game')!
    const worldId = db.worlds.find((x) => x.name === 'First Night World')!.id
    expect(campaign.visibility).toBe('players')

    // The party, one name a line (blank lines and a repeat left out), with Undo.
    const party = page.locator('form.add-party')
    await expect(party).toContainText('players who join can also write up their own', { ignoreCase: true })
    await party.getByRole('textbox').fill('Brannoc the Bold\n\nIsolde Fenn\nbrannoc the bold\n')
    await party.getByRole('button', { name: 'Add player characters (2)' }).click()
    await expect(toast(page)).toContainText('Added 2 player characters to the party.')
    await expect(page.getByText('Isolde Fenn').first()).toBeVisible()
    db = await readDatabase(page)
    const pcs = db.entities.filter((e) => e.type === 'pc')
    expect(pcs.map((e) => e.name).sort()).toEqual(['Brannoc the Bold', 'Isolde Fenn'])
    for (const e of pcs) expect(e).toMatchObject({ campaignId: campaign.id, visibility: 'players', gmNotes: '' })
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(party).toBeVisible()
    expect((await readDatabase(page)).entities.filter((e) => e.type === 'pc')).toEqual([])
    await party.getByRole('textbox').fill('Brannoc the Bold')
    await party.getByRole('button', { name: 'Add player characters', exact: true }).click()
    await expect(party).toHaveCount(0)

    // New › Player character starts visible too, and the editor says so.
    await open(page, `${w}/characters`)
    await page.getByRole('button', { name: /\+ New player character/ }).first().click()
    await expect(page.getByRole('group', { name: 'Who can read this page' }).getByRole('button', { name: /Players (can see this|see it)/ })).toHaveAttribute('aria-pressed', 'true')
    const name = page.locator('.title-block input').first()
    await name.fill('Wren of the Ford')
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect.poll(async () => (await readDatabase(page)).entities.find((e) => e.name === 'Wren of the Ford')?.visibility).toBe('players')

    // A place, GM only as every page starts.
    const place = { id: crypto.randomUUID(), worldId, type: 'location', name: 'Mill Ford', summary: 'A town on the river.', body: '', gmNotes: 'ZZSECRET the miller', visibility: 'gm', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now() }
    await putBack(page, 'entities', [[place.id, place]])

    // Getting started's reveal step: what players get now, and a starter set in one pass.
    await open(page, w)
    // (Getting started leads with the first session here; the reveal step is under All the steps.)
    await page.locator('.getting-started').getByText('All the steps').click()
    const step = page.locator('.getting-started [data-step="reveal"]')
    await expect(step).toContainText('the player characters and campaigns you make start visible')
    await step.getByRole('button', { name: 'What players will see' }).click()
    const check = step.locator('.players-will-see')
    await expect(check).toContainText('Right now players get 2 pages, 0 maps and 0 sessions of the campaign. Everything else is GM only: 1 page.')
    await check.getByRole('button', { name: 'Reveal a starter set…' }).click()
    await check.getByLabel('Mill Ford').check()
    await check.getByRole('button', { name: 'Review and reveal 1 thing…' }).click()
    const review = page.getByRole('dialog', { name: 'Reveal 1 thing to players?' })
    await expect(review).toContainText('Mill Ford')
    await expect(review).toContainText('the name and the summary')
    await review.getByRole('button', { name: 'Reveal to players' }).click()
    await expect(toast(page)).toContainText('Revealed 1 thing to players.')
    await expect.poll(async () => (await getRecord(page, 'entities', place.id))?.visibility).toBe('players')
    await expect(check).toContainText('Right now players get 3 pages')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', place.id))?.visibility).toBe('gm')

    // A revealed page of a campaign kept GM only isn't among the pages players get: it is counted apart (LIVE-10).
    const quiet = { ...campaign, id: crypto.randomUUID(), name: 'The Quiet Game', visibility: 'gm' }
    await putBack(page, 'campaigns', [[quiet.id, quiet as never]])
    await putBack(page, 'entities', [[place.id, { ...place, visibility: 'players', campaignId: quiet.id }]])
    await open(page, w)
    await page.locator('.getting-started').getByText('All the steps').click()
    await step.getByRole('button', { name: 'What players will see' }).click()
    await expect(check).toContainText('Right now players get 2 pages')
    await expect(check).toContainText('“The Quiet Game” is GM only, so players get none of its sessions yet. 1 revealed page of it reaches only a player whose character is in it, and anyone with the public wiki link.')
  } finally {
    await context.close()
  }
})

test('a second campaign’s box says one thing (LIVE-10)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const all = (await readDatabase(page)).campaigns.filter((c) => c.worldId === world.id)
  const was = await Promise.all(all.map(async (c) => [c.id, await getRecord(page, 'campaigns', c.id)] as [string, Awaited<ReturnType<typeof getRecord>>]))
  try {
    for (const c of all) await patchRecord(page, 'campaigns', c.id, { visibility: 'players' })
    await open(page, w)
    await page.getByRole('button', { name: '+ Another campaign' }).first().click()
    const box = page.getByRole('dialog', { name: 'New campaign' })
    await expect(box).toContainText('so this one starts GM only')
    await expect(box).toContainText('Its sessions and pages start GM only too.')
    await expect(box).not.toContainText('straight away')
    await box.getByRole('button', { name: 'Cancel' }).click()
  } finally {
    await putBack(page, 'campaigns', was)
  }
})

test('a revealed session of a campaign still GM only says so, and Wrap up offers to reveal the campaign (JOURNEYS-1)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const wasCampaign = await patchRecord(page, 'campaigns', s1.campaignId, { visibility: 'gm' })
  const wasSession = await patchRecord(page, 'sessions', s1.id, { visibility: 'players', playedAt: Date.now() })
  try {
    await open(page, `${w}/s/${s1.id}?tab=wrap`)
    await expect(page.locator('.strip-facts')).toContainText('players can see this once the campaign is revealed')
    await expect(page.locator('.strip-facts')).not.toContainText(/players can see this$/)
    const chip = page.locator('.show-players').first()
    await expect(chip).toContainText('is still GM only, so players can’t see it yet')
    await chip.getByRole('button', { name: 'Reveal the campaign' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', s1.campaignId))?.visibility).toBe('players')
    await expect(page.locator('.strip-facts')).not.toContainText('once the campaign is revealed')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', s1.campaignId))?.visibility).toBe('gm')

    // Revealing the recap from the review offers the campaign too, ticked.
    await patchRecord(page, 'sessions', s1.id, { visibility: 'gm' })
    await open(page, `${w}/s/${s1.id}?tab=wrap`)
    await page.locator('.show-players').first().getByRole('button', { name: /Reveal to players…/ }).click()
    const tick = page.getByLabel(/Reveal the campaign .* too/)
    await expect(tick).toBeChecked()
    await page.locator('.reveal-review').getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', s1.campaignId))?.visibility).toBe('players')
    expect((await getRecord(page, 'sessions', s1.id))?.visibility).toBe('players')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', s1.campaignId))?.visibility).toBe('gm')
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.visibility).toBe('gm')
  } finally {
    await putBack(page, 'campaigns', [[s1.campaignId, wasCampaign]])
    await putBack(page, 'sessions', [[s1.id, wasSession]])
  }
})
