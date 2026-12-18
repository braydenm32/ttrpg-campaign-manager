import { expect, open, setView, test } from './fixtures'
import { readDatabase } from './lib/world'
import { getRecord, putBack, type Row } from './lib/records'
import { inCampaign, reachesPlayer, withheldCampaigns } from '../src/campaignRule'

/**
 * Pages that belong to a campaign (December 2026). In a world with two campaigns any page can belong to
 * one: the GM can narrow the lists, the Desk and search to it (the Campaign box, a choice of the device),
 * and a player gets a campaign's pages only when one of their characters plays in it. The server decides
 * that (`supabase/tests/campaign_pages.sql` holds the same cases); here, the app's own sum, used for the
 * GM's view as one player.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share the world.
 */

test.describe('which campaign reaches a player (no browser)', () => {
  const main = { id: 'main', visibility: 'players' as const }
  const second = { id: 'second' }
  const hidden = { id: 'hidden', visibility: 'gm' as const }

  test('the same cases as the server', () => {
    const held = (campaigns: { id: string; visibility?: 'gm' | 'players' }[], characters: { campaignId?: string }[]) => [...withheldCampaigns(campaigns, characters)].sort()
    // Two campaigns players can see: each character's campaign, and never the hidden one without a character in it.
    expect(held([main, second, hidden], [{ campaignId: 'main' }])).toEqual(['hidden', 'second'])
    expect(held([main, second], [{ campaignId: 'main' }, { campaignId: 'second' }])).toEqual([])
    // No character yet: every campaign. A character in no campaign, or one that is gone: all the ones players can see.
    expect(held([main, second], [])).toEqual(['main', 'second'])
    expect(held([main, second, hidden], [{ campaignId: 'main' }, {}])).toEqual(['hidden'])
    expect(held([main, second], [{ campaignId: 'gone' }])).toEqual([])
    // One campaign players can see: only the hidden one is held back, from those with no character in it.
    expect(held([main, hidden], [])).toEqual(['hidden'])
    expect(held([main, hidden], [{ campaignId: 'hidden' }])).toEqual([])

    const w = new Set(['second', 'hidden'])
    expect(reachesPlayer({ type: 'npc', campaignId: 'main' }, w)).toBe(true)
    expect(reachesPlayer({ type: 'npc', campaignId: 'second' }, w)).toBe(false)
    expect(reachesPlayer({ type: 'npc', campaignId: 'hidden' }, w)).toBe(false)
    expect(reachesPlayer({ type: 'npc' }, w)).toBe(true)
    expect(reachesPlayer({ type: 'npc', campaignId: 'gone' }, w)).toBe(true)
    // Player characters always reach players, and so does a page shown to that player by name.
    expect(reachesPlayer({ type: 'pc', campaignId: 'second' }, w)).toBe(true)
    expect(reachesPlayer({ type: 'npc', campaignId: 'second' }, w, true)).toBe(true)
    // A session or a campaign is given by its campaign.
    expect(reachesPlayer({ campaignId: 'second' }, w)).toBe(false)
    // The GM's own Campaign box: a page of a campaign that is gone is the shared world's.
    expect(inCampaign({ campaignId: 'gone' }, 'main', new Set(['main', 'second']))).toBe(true)
    expect(inCampaign({ campaignId: 'second' }, 'main', new Set(['main', 'second']))).toBe(false)
  })
})

test.describe('on a laptop', () => {
  test.skip(({ device }) => device === 'phone', 'The same on a phone; the screens themselves are checked by the screen tests.')

  test('a page can belong to a campaign; the Campaign box narrows the lists and search, and a player of another campaign doesn’t get it', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, w)
    const db = await readDatabase(page)
    const main = db.campaigns[0]
    expect(main).toBeTruthy()
    const second: Row = { id: crypto.randomUUID(), worldId: world.id, name: 'Test Second Table', description: '', system: 'System agnostic', status: 'active', createdAt: Date.now() }
    // A page players can read whose name no other page mentions (GM notes too: the GM's search reads them), so search finds it alone.
    const said = (name: string) => db.entities.some((o) => o.name !== name && `${o.name} ${o.summary ?? ''} ${o.body ?? ''} ${o.gmNotes ?? ''} ${(o as { aliases?: string[] }).aliases?.join(' ') ?? ''}`.includes(name))
    const place = db.entities.find((e) => e.type !== 'pc' && !e.template && e.visibility === 'players' && e.name.length > 6 && !said(e.name))!
    const borrin = world.page('Borrin Halt')
    const [placeBefore, borrinBefore] = await Promise.all([getRecord(page, 'entities', place.id), getRecord(page, 'entities', borrin.id)])
    await putBack(page, 'campaigns', [[second.id, second]])
    try {
      // In its editor: the campaign a page belongs to (only with two campaigns).
      await open(page, `${w}/p/${place.id}`)
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
      const pick = page.locator('label', { hasText: /^Campaign/ }).locator('select')
      await expect(pick).toBeVisible()
      await pick.selectOption({ label: main.name })
      await page.getByRole('button', { name: 'Save', exact: true }).first().click()
      await expect.poll(async () => (await getRecord(page, 'entities', place.id))?.campaignId).toBe(main.id)

      // Narrowed to the second table, a page of Main is left out of Everything and search; Main brings it back.
      await open(page, `${w}/everything?q=${encodeURIComponent(place.name)}`)
      const found = page.locator('.everything-found').getByRole('link', { name: place.name, exact: true })
      await expect(found).toBeVisible()
      const box = page.getByLabel('Show the pages of')
      await box.selectOption({ label: 'Test Second Table' })
      await expect(found).toHaveCount(0)
      await box.selectOption({ label: main.name })
      await expect(found).toBeVisible()
      await box.selectOption({ label: 'Test Second Table' })
      // The same choice holds on the list of its kind.
      await page.keyboard.press('Control+k')
      await page.getByRole('dialog', { name: 'Search' }).getByLabel('Search', { exact: true }).fill(place.name)
      await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).not.toContainText(place.name)
      await page.keyboard.press('Escape')
      await page.getByLabel('Show the pages of').first().selectOption({ label: 'All campaigns' })

      // As a player whose character plays in the second table: Main's page doesn't reach them.
      await putBack(page, 'entities', [[borrin.id, { ...borrinBefore!, campaignId: second.id }]])
      await setView(page, world, 'player')
      await open(page, `${w}/everything?q=${encodeURIComponent(place.name)}`)
      await page.locator('.preview-as select').selectOption({ label: 'Borrin Halt' })
      await expect(page.locator('.everything-found')).toHaveCount(0)
      // Every player (no one player picked) still gets it.
      await page.locator('.preview-as select').selectOption({ label: 'Every player' })
      await expect(found).toBeVisible()
    } finally {
      await setView(page, world, 'gm')
      await page.evaluate((id) => localStorage.removeItem(`atlas.campaignFilter.${id}`), world.id)
      await page.evaluate((id) => localStorage.removeItem(`previewAs.${id}`), world.id)
      await putBack(page, 'entities', [
        [place.id, placeBefore],
        [borrin.id, borrinBefore],
      ])
      await putBack(page, 'campaigns', [[second.id, null]])
    }
  })
})
