import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack } from './lib/records'

/**
 * The Atlas and Story screens, on a laptop and a phone: a page says in one control who can see it,
 * reveals only after a short review and hides with Undo; the breadcrumb starts at the list (never
 * the world's name) and folds on a phone; players get none of the GM's bits of a page; map pins
 * carry their names and, on a phone, open in a sheet over the map; the Quests board keeps its search when
 * you come Back, and Timeline keeps Line, List or Month in the address; a page's picture can be one
 * already in the world ("Use an existing image").
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

const toast = (page: Page) => page.locator('.undo-toast')

test('a page’s visibility control says who can see it, reveals after a review, and Undo hides it again', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const secret = world.dump.entities.find(
    (e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && e.gmNotes.trim() && !(e as { revealedTo?: string[] }).revealedTo?.length,
  )!
  await open(page, `${w}/p/${world.pageSlugs.get(secret.id)}`)
  const before = await getRecord(page, 'entities', secret.id)
  try {
    const control = page.locator('.page-strip .vis-control')
    await expect(control).toHaveClass(/\bgm\b/)
    await expect(control).toContainText('GM only')

    // Revealing shows what players would get, and what stays with the GM, before anything changes.
    await control.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`Reveal “${secret.name}” to players?`)
    await expect(dialog).toContainText('Players will see')
    await expect(dialog).toContainText('GM notes')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(control).toContainText('GM only')
    expect((await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')

    await control.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reveal to players' }).click()
    await expect(control).toContainText('Players can see this')
    await expect(control).toHaveClass(/\bplayers\b/)
    await expect(toast(page)).toContainText('revealed to players')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(control).toContainText('GM only')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')

    // Hiding a page players can see asks once, then offers Undo.
    await control.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reveal to players' }).click()
    await expect(control).toContainText('Players can see this')
    await control.click()
    await expect(page.getByRole('dialog')).toContainText(`Make “${secret.name}” GM only again?`)
    await page.getByRole('dialog').getByRole('button', { name: 'Make it GM only' }).click()
    await expect(control).toContainText('GM only')
    await expect(toast(page)).toContainText('is GM only again')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
  } finally {
    await putBack(page, 'entities', [[secret.id, before]])
  }
})

test('hiding a page also revealed to a player by name says they keep it, and can hide it from them too', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const secret = world.dump.entities.find(
    (e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && !(e as { revealedTo?: string[] }).revealedTo?.length,
  )!
  await open(page, w)
  const before = await getRecord(page, 'entities', secret.id)
  await putBack(page, 'entities', [[secret.id, { ...before!, visibility: 'players', revealedTo: ['test-player'] }]])
  try {
    await open(page, `${w}/p/${world.pageSlugs.get(secret.id)}`)
    const control = page.locator('.page-strip .vis-control')
    await expect(control).toContainText('Players can see this')

    // The default keeps it with the player it was revealed to, and says so.
    await control.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`Hide “${secret.name}” from players?`)
    await expect(dialog).toContainText('1 player can still see it')
    await dialog.getByRole('button', { name: 'Hide from everyone else' }).click()
    await expect(control).toContainText('Revealed to 1 player')
    await expect(toast(page)).toContainText('1 player can still see it')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.revealedTo).toEqual(['test-player'])
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(control).toContainText('Players can see this')

    // "Hide from … too" clears it for them as well, and Undo gives it back to them.
    await control.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Hide from 1 player too' }).click()
    await expect(control).toContainText('GM only')
    await expect(toast(page)).toContainText('is GM only again')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.revealedTo ?? null).toBe(null)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(control).toContainText('Players can see this')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.revealedTo).toEqual(['test-player'])
  } finally {
    await putBack(page, 'entities', [[secret.id, before]])
  }
})

test('the breadcrumb starts at the list, not the world, and folds the middle on a phone', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  // The Lantern Keep sits in Lantern Hill, in Cinderford, and further out still.
  await open(page, `${w}/p/${world.pageSlug('The Lantern Keep')}`)
  const crumbs = page.getByRole('navigation', { name: 'Where this page sits' })
  await expect(crumbs.getByRole('link').first()).toHaveText('Places')
  await expect(crumbs.getByRole('link', { name: 'Lantern Hill' })).toBeVisible()
  await expect(crumbs).not.toContainText(world.world.name + ' ›')
  if (device === 'phone') {
    await expect(crumbs.getByRole('link', { name: 'Cinderford' })).toBeHidden()
    await expect(crumbs.locator('.crumb-dots')).toBeVisible()
    expect(await crumbs.evaluate((n) => n.scrollWidth <= n.clientWidth + 1)).toBe(true)
  } else {
    await expect(crumbs.getByRole('link', { name: 'Cinderford' })).toBeVisible()
  }
})

test('players see a page without the GM’s control, notes, edit date or Edit button', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const shared = world.playerPages.find((e) => e.type === 'npc' && e.gmNotes.trim())!
  await setView(page, world, 'player')
  await open(page, `${w}/p/${world.pageSlugs.get(shared.id)}`)
  await expect(page.getByRole('heading', { name: shared.name, level: 1 })).toBeVisible()
  await expect(page.locator('.vis-control')).toHaveCount(0)
  await expect(page.locator('#page-gm-notes')).toHaveCount(0)
  await expect(page.locator('.seen-mark')).toHaveCount(0)
  await expect(page.locator('.page-strip')).not.toContainText('Edited')
  await expect(page.locator('.page-strip').getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(page.locator('.page-strip').getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(shared.gmNotes.trim().split('\n')[0].slice(0, 60))
})

test('map pins carry their names, and on a phone a pin opens in a sheet over the map', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${world.map('Cinderford').id}`)
  const names = page.locator('.leaflet-tooltip.pin-name')
  await expect(names.first()).toBeVisible()
  const toggle = page.getByRole('button', { name: 'Names' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  // Only where the party is keeps its name.
  await expect(page.locator('.leaflet-tooltip.pin-name:not(.here)')).toHaveCount(0)
  await toggle.click()
  await expect(names.first()).toBeVisible()

  if (device === 'phone') {
    const map = await page.locator('.leaflet-container').boundingBox()
    // The map starts near the top of the screen, not below a stack of buttons.
    expect(map!.y).toBeLessThan(260)
    // The pin in view nearest the middle of the map, tapped.
    const pin = await page.locator('.map-pin').evaluateAll((els) => {
      const mid = { x: innerWidth / 2, y: innerHeight / 2 }
      const boxes = els.map((el) => el.getBoundingClientRect()).filter((r) => r.left > 60 && r.right < innerWidth - 10 && r.top > 300 && r.bottom < innerHeight - 120)
      boxes.sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))
      return boxes[0] && { x: boxes[0].x + boxes[0].width / 2, y: boxes[0].y + boxes[0].height / 2 }
    })
    expect(pin).toBeTruthy()
    await page.mouse.click(pin!.x, pin!.y)
    const sheet = page.locator('.map-panel.sheet')
    await expect(sheet).toBeVisible()
    const box = (await sheet.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(844 + 1)
    expect(box.y).toBeGreaterThan(200)
  }
})

test('The Quests board keeps its search when you come Back from a quest', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'The address is the same on a phone.')
  const w = `/w/${world.slug}`
  await open(page, `${w}/quests`)
  // The card's name may start with how pressing it is (an icon, and its word for a screen reader): search by the quest's own words.
  const name = await page
    .locator('.thread-name')
    .first()
    .evaluate((el) => {
      const copy = el.cloneNode(true) as HTMLElement
      copy.querySelectorAll('.thread-urgency').forEach((x) => x.remove())
      return (copy.textContent ?? '').trim()
    })
  const words = name.slice(0, 12).trim()
  const search = page.getByRole('searchbox', { name: 'Filter quests' })
  await search.fill(words)
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe(words)
  await page.locator('.thread-name', { hasText: name }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
  await page.goBack()
  await expect(search).toHaveValue(words)
  await expect(page.locator('.thread-name', { hasText: name }).first()).toBeVisible()
})

test('Timeline keeps Line, List or Month in the address, and Back steps between them', async ({ page, world, device }) => {
  // The Line comes first where there's room for it; on a phone the List does. The address names the view only when it isn't that one.
  const phone = device === 'phone'
  const w = `/w/${world.slug}`
  const first = phone ? page.locator('.timeline-era').first() : page.locator('.tl-box')
  await open(page, `${w}/timeline`)
  await expect(first).toBeVisible()
  await expect(page.locator('.segmented').getByRole('button', { name: phone ? 'List' : 'Line' })).toHaveClass(/\bon\b/)
  await page.locator('.segmented').getByRole('button', { name: 'Month' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/timeline?view=month`)
  await expect(page.locator('.timeline-era')).toHaveCount(0)
  await expect(page.locator('.tl-box')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.segmented').getByRole('button', { name: 'Month' })).toHaveClass(/\bon\b/)
  await page.goBack()
  await expect.poll(() => here(page)).toBe(`${w}/timeline`)
  await expect(first).toBeVisible()
  // The other one of the two is a tap away, and stays through a reload.
  await page.locator('.segmented').getByRole('button', { name: phone ? 'Line' : 'List' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/timeline?view=${phone ? 'line' : 'list'}`)
  await page.reload()
  await expect(phone ? page.locator('.tl-box') : page.locator('.timeline-era').first()).toBeVisible()
  if (phone) expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
})

test('Places, People and Legends each switch between their two kinds, and headings follow the tabs', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  for (const [path, heading, kinds] of [
    ['locations', 'Places', ['Places', 'Shops']],
    ['npcs', 'People', ['NPCs', 'Player characters']],
    ['lore', 'Legends', ['Legends', 'Deities']],
  ] as const) {
    await open(page, `${w}/${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(heading)
    for (const k of kinds) await expect(page.locator('.people-switch').getByRole('link', { name: k })).toBeVisible()
  }
  // The second kind opens its own list.
  await open(page, `${w}/locations`)
  await page.locator('.people-switch').getByRole('link', { name: 'Shops' }).click()
  // The switch names the kind it is on, so no line over the heading repeats it (FIRSTRUN-11).
  await expect(page.locator('.people-switch').getByRole('link', { name: 'Shops' })).toHaveClass(/\bon\b/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Places')
  await expect(page.locator('.kicker')).toHaveCount(0)
  // Loose threads are quests now: the old board's address opens the Quests board, with what it was searching for.
  await open(page, `${w}/threads?q=shadow`)
  await expect.poll(() => here(page)).toBe(`${w}/quests?q=shadow`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Quests')
  await expect(page.locator('.thread-board')).toBeVisible()
  await expect(page.locator('.thread-name', { hasText: 'Borrin' }).first()).toBeVisible()
})

test('for players, People also switches to Factions; the GM keeps a Factions tab of its own', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  // The GM: People holds two kinds, and Factions is its own screen with no switch.
  await open(page, `${w}/npcs`)
  await expect(page.locator('.people-switch').getByRole('link', { name: 'Factions' })).toHaveCount(0)
  await open(page, `${w}/factions`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Factions')
  await expect(page.locator('.people-switch')).toHaveCount(0)
  // A player: Factions is the third choice on People, and opens the list of factions under People.
  await setView(page, world, 'player')
  await open(page, `${w}/npcs`)
  await page.locator('.people-switch').getByRole('link', { name: 'Factions' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/factions`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('People')
  // The switch names the kind it is on, so no line over the heading repeats it (FIRSTRUN-11).
  await expect(page.locator('.people-switch').getByRole('link', { name: 'Factions' })).toHaveClass(/\bon\b/)
  await expect(page.locator('.kicker')).toHaveCount(0)
  await expect(page.locator('.entity-cards > *').first()).toBeVisible()
})

test('“Use an existing image” puts a picture already in the world on a page, without uploading it again', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const pictured = (e: (typeof world.dump.entities)[number]) => (e as { imageId?: string }).imageId
  // A person with a portrait, and another person to give the same portrait to.
  const all = world.dump.entities
  const people = all.filter((e) => e.type === 'npc' && !e.template && all.filter((o) => o.name === e.name).length === 1)
  // Its picture is named after it alone (no other page uses it, no other name contains it).
  const from = people.find(
    (e) => pictured(e) && !all.some((o) => o !== e && (pictured(o) === pictured(e) || o.name.toLowerCase().includes(e.name.toLowerCase()))),
  )!
  const to = people.find((e) => e !== from && pictured(e) !== pictured(from))!
  expect(from && to).toBeTruthy()
  await open(page, `${w}/p/${world.pageSlug(to.name)}?edit=1`)
  const before = await getRecord(page, 'entities', to.id)
  const filesBefore = await countFiles(page, world.id)
  try {
    await page.getByRole('button', { name: 'Use an existing image' }).click()
    const dialog = page.getByRole('dialog', { name: 'Use an existing image' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('searchbox', { name: 'Find a picture' }).fill(from.name)
    await dialog.getByRole('button', { name: from.name, exact: true }).first().click()
    await expect(dialog).toHaveCount(0)
    // Still in the editor (picking didn't save or leave), with the picture showing.
    await expect(page.locator('.label', { hasText: 'Image' }).locator('xpath=..').locator('img.portrait')).toBeVisible()
    await page.locator('.editor-bar').getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', to.id)) as { imageId?: string } | undefined)?.imageId).toBe(pictured(from))
    // The picture isn't copied: the world has no new file.
    expect(await countFiles(page, world.id)).toBe(filesBefore)
  } finally {
    await putBack(page, 'entities', [[to.id, before]])
  }
})

/** How many files a world has, read straight from the database. */
function countFiles(page: Page, worldId: string) {
  return page.evaluate(
    (id) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const r = idb.transaction('assets', 'readonly').objectStore('assets').index('worldId').count(id)
          r.onsuccess = () => {
            idb.close()
            resolve(r.result)
          }
          r.onerror = () => reject(r.error)
        }
      }),
    worldId,
  )
}

test('a long list draws its first cards and the rest as it is scrolled, with the counts and the filter over every page (SPEED-6)', async ({ page, world }) => {
  const npcs = world.dump.entities.filter((e) => e.type === 'npc' && !e.template)
  test.skip(npcs.length <= 60, 'the example has too few people to need it')
  const cards = page.locator('.entity-cards > .card')
  await open(page, `/w/${world.slug}/npcs`)
  await expect(cards).toHaveCount(60)
  await expect(page.locator('.draw-more')).toContainText(`60 of ${npcs.length} shown`)
  await expect(page.locator('.list-seen')).toContainText(`${npcs.length} pages`)
  // “Show all” draws every card at once, for the browser's own find. (Pressed where it is: scrolling down to it would draw the rest by itself.)
  await page.getByRole('button', { name: `Show all ${npcs.length}` }).evaluate((b: HTMLElement) => b.click())
  await expect(cards).toHaveCount(npcs.length)
  await expect(page.locator('.draw-more')).toHaveCount(0)
  // The filter looks through every page, drawn or not: the last one by name is found.
  const last = [...npcs].sort((a, b) => b.name.localeCompare(a.name))[0]
  await open(page, `/w/${world.slug}/npcs?q=${encodeURIComponent(last.name)}`)
  await expect(cards.filter({ hasText: last.name }).first()).toBeVisible()
  // Scrolling near the end draws the rest.
  await open(page, `/w/${world.slug}/npcs`)
  await expect(cards.first()).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(cards).toHaveCount(npcs.length)
})

test('“Mentioned in” lists every page whose text links to this one, by any of its names (SPEED-7: worked out once per change of the pages)', async ({ page, world }) => {
  const target = world.page('Ford Street') as unknown as { id: string; name: string; aliases?: string[] }
  const names = new Set([target.name, ...(target.aliases ?? [])].map((n) => n.trim().toLowerCase()))
  const linking = (world.dump.entities as unknown as { id: string; body?: string; template?: boolean; type: string; customType?: string }[]).filter(
    (e) => e.id !== target.id && !e.template && !(e.type === 'custom' && (e.customType === 'story' || e.customType === 'chapter')) && [...(e.body ?? '').matchAll(/\[\[([^\]|]+)/g)].some((m) => names.has(m[1].trim().toLowerCase())),
  )
  await open(page, `/w/${world.slug}/p/${target.id}`)
  if (!linking.length) return await expect(page.locator('#page-mentioned')).toHaveCount(0)
  await expect(page.locator('#page-mentioned .count')).toHaveText(String(linking.length))
  // Opening another page and coming back gives the same answer from the kept index.
  await page.goBack()
  await page.goForward()
  await expect(page.locator('#page-mentioned .count')).toHaveText(String(linking.length))
})
