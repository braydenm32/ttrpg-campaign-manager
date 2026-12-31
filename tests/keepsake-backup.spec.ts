import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * A keepsake still being written is safe in a backup: on a finished campaign the GM types an epilogue
 * and closing words (nothing is given to players), saves the world's backup file, and opens it in
 * another browser with nothing in it (another device). The words are in their boxes there, by the same
 * character, and players there have been given nothing. A map's earlier picture shown to players
 * (src/mapPictures.ts) is still that map's, shown, and can be hidden. A backup from before the app had
 * keepsakes opens as it always did.
 */

test.skip(({ device }) => device !== 'laptop', 'the same file on a phone')

const words = async (page: Page) => {
  const card = page.locator('#keepsake')
  await expect(card.getByRole('heading', { name: /The keepsake/ })).toBeVisible()
  return card
}

test('a keepsake’s draft and a shown earlier picture come back from a backup on another device', async ({ page, world, browser }) => {
  test.setTimeout(240_000)
  const campaign = world.dump.campaigns[0]
  const map = world.map('The Ashenreach')
  const w = `/w/${world.slug}`
  await setView(page, world, 'gm')
  await open(page, w)
  const worldBefore = (await getRecord(page, 'worlds', world.id))!
  const campaignBefore = await patchRecord(page, 'campaigns', campaign.id, { status: 'finished' })
  const picture = (world.dump.maps as unknown as { id: string; imageId: string; playerImageId?: string; fog?: { on?: boolean } }[]).find((m) => m.id !== map.id && m.imageId && !m.fog?.on && !m.playerImageId)!.imageId
  try {
    await putBack(page, 'worlds', [[world.id, { ...worldBefore, gmScreen: { pages: [], rolls: [], ...(worldBefore.gmScreen as object), mapAges: { [map.id]: [{ id: 'age-1', until: { year: 1 }, imageId: picture }] } } } as Row]])
    await putBack(page, 'pins', [['age-1', { id: 'age-1', worldId: world.id, mapId: map.id, label: '', kind: 'point', color: '#000000', visibility: 'players', picture: true, note: `![](asset:${picture})`, since: { year: 2 }, until: { year: 1 } }]])
    await open(page, `${w}/c/${campaign.id}`)
    const card = await words(page)
    const box = card.getByRole('textbox', { name: /^Epilogue: / }).first()
    const who = (await box.getAttribute('aria-label'))!
    await box.fill('ZZDRAFT She opened a bakery by the ford.')
    await card.getByRole('textbox', { name: /closing/i }).fill('ZZCLOSING Thank you for every night of it.')
    await expect.poll(async () => JSON.stringify((await getRecord(page, 'worlds', world.id))?.gmScreen ?? {})).toMatch(/ZZDRAFT[\s\S]*ZZCLOSING|ZZCLOSING[\s\S]*ZZDRAFT/)
    await open(page, `${w}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    const file = await download.path()

    const other = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 1366, height: 860 }, serviceWorkers: 'block' })
    const host = new URL(page.url()).host
    await other.route((url) => url.host !== host, (route) => route.abort())
    try {
      const there = await other.newPage()
      await open(there, '/')
      await there.locator('input[type=file]').first().setInputFiles(file)
      await there.waitForURL(/\/w\/[^/]+/, { timeout: 90_000 })
      const read = (table: string) =>
        there.evaluate(
          (table) =>
            new Promise<Record<string, unknown>[]>((ok, no) => {
              const req = indexedDB.open('ttrpg-campaign-manager')
              req.onerror = () => no(req.error)
              req.onsuccess = () => {
                const all = req.result.transaction(table, 'readonly').objectStore(table).getAll()
                all.onsuccess = () => {
                  req.result.close()
                  ok(all.result as Record<string, unknown>[])
                }
              }
            }),
          table,
        )
      // (its files are unpacked just after the world opens, in this tab)
      await expect.poll(async () => (await read('assets')).length, { timeout: 90_000 }).toBeGreaterThan(1)
      await expect(there.locator('[data-world-loading]')).toHaveCount(0, { timeout: 90_000 })
      const slug = new URL(there.url()).pathname.split('/')[2]
      const camp = (await read('campaigns')).find((c) => c.name === campaign.name)!
      expect(camp.id).not.toBe(campaign.id)
      await open(there, `/w/${slug}/c/${camp.id}`)
      const theirs = await words(there)
      await expect(theirs.getByRole('textbox', { name: who, exact: true })).toHaveValue('ZZDRAFT She opened a bakery by the ford.')
      await expect(theirs.getByRole('textbox', { name: /closing/i })).toHaveValue('ZZCLOSING Thank you for every night of it.')
      // Still a draft: players have been given nothing.
      await expect(theirs).not.toContainText('Players have it since')
      expect(JSON.stringify(camp)).not.toMatch(/ZZDRAFT|ZZCLOSING/)

      // The earlier picture is one picture, shown, of the map as it is here, and hiding it takes it from players.
      const here = (await read('maps')).find((m) => m.name === 'The Ashenreach')!
      const carrier = (await read('pins')).find((p) => p.picture)!
      expect(carrier.mapId).toBe(here.id)
      expect((await read('assets')).map((a) => `![](asset:${a.id})`)).toContain(carrier.note)
      await open(there, `/w/${slug}/maps/${here.id}`)
      await there.getByRole('button', { name: 'Map settings' }).click()
      await expect(there.locator('.map-age')).toHaveCount(1)
      const eye = there.locator('.map-age .vis-control')
      await expect(eye).toContainText('Players can see this')
      await eye.click()
      await expect(eye).toContainText('GM only')
      // (hidden, not deleted: src/mapPictures.ts)
      expect((await read('pins')).filter((p) => p.picture).map((p) => p.visibility)).toEqual(['gm'])

      // A backup from before keepsakes (no gmScreen at all) still opens.
      const id = crypto.randomUUID()
      const old = { format: 'campaign-codex-world', version: 1, exportedAt: '2026-01-01T00:00:00.000Z', world: { id, name: 'Before keepsakes', description: '', system: 'Any', createdAt: 1, updatedAt: 1 }, campaigns: [{ id: crypto.randomUUID(), worldId: id, name: 'An old one', description: '', system: '', status: 'finished', createdAt: 1 }], entities: [], maps: [], pins: [], sounds: [], boards: [], sessions: [], assets: [] }
      await open(there, '/')
      await there.locator('input[type=file]').first().setInputFiles({ name: 'old.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) })
      await expect.poll(async () => (await read('worlds')).map((x) => x.name)).toContain('Before keepsakes')
    } finally {
      await other.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    await putBack(page, 'campaigns', [[campaign.id, campaignBefore]])
    await putBack(page, 'pins', [['age-1', null]])
  }
})
