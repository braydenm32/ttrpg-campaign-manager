import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { Detail, Entity } from '../src/db'
import { DRESS_IDEAS, dressLink, dressOf, isDressKey } from '../src/fashion'
import { LOOKUP_HOSTS, referenceSources, REFERENCE_SOURCES, sourcesFor, SYSTEM_SOURCES } from '../src/lookup/sources'

/**
 * Worldbuilding references (Look it up's second half) and the Dress detail, on a laptop.
 *
 * Without a browser: the words of a Dress detail find the right page (a decade, a century, a named
 * age, a people; nothing for words that name none), and a person takes Dress from a page they are
 * tied to, never from a detail the reader may not see.
 *
 * In the example world: the references search Wikipedia (answered here, nothing leaves the machine)
 * and keep an article with its credit; the other sites are links that carry the words searched;
 * players get the section but can't keep anything; a Dress detail on a faction shows on its page with
 * its link, and on a person tied to it. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const FIT = 'https://fashionhistory.fitnyc.edu'

test('a Dress detail’s words find the page about what was worn then', () => {
  expect(isDressKey('Dress')).toBe(true)
  expect(isDressKey(' clothing ')).toBe(true)
  expect(isDressKey('Address')).toBe(false)
  expect(isDressKey('Dressmaker')).toBe(false)

  // A decade from 1400 is one of the Timeline's essays; a year or a span lands on its decade.
  expect(dressLink('1480s')?.url).toBe(`${FIT}/1480-1489/`)
  expect(dressLink('The 1480’s, Burgundian court, worn and patched')?.url).toBe(`${FIT}/1480-1489/`)
  expect(dressLink('c. 1485')?.url).toBe(`${FIT}/1480-1489/`)
  expect(dressLink('1480–1489')?.url).toBe(`${FIT}/1480-1489/`)
  expect(dressLink('2010s')?.url).toBe(`${FIT}/2010-2019/`)
  expect(dressLink('1320')?.url).toBe(`${FIT}/1300-1349/`)
  expect(dressLink('1380s')?.url).toBe(`${FIT}/1350-1399/`)
  // Centuries: the Timeline's list from the 14th, Wikipedia before.
  expect(dressLink('15th century')?.url).toBe(`${FIT}/category/15th-century/`)
  expect(dressLink('Fifteenth-century Florence')?.url).toBe(`${FIT}/category/15th-century/`)
  expect(dressLink('21st century')?.url).toBe(`${FIT}/category/21st-century/`)
  expect(dressLink('12th century')?.site).toBe('Wikipedia')
  expect(decodeURIComponent(dressLink('12th century')!.url)).toContain('1100–1200 in European fashion')
  expect(decodeURIComponent(dressLink('9th c.')!.url)).toContain('Early medieval European dress')
  // Named ages and peoples; a people says more than the century beside it.
  expect(dressLink('Tudor')?.url).toBe(`${FIT}/1530-1539/`)
  expect(dressLink('Regency, a little behind the fashion')?.url).toBe(`${FIT}/1810-1819/`)
  expect(dressLink('Byzantine, 10th century')?.url).toBe(`${FIT}/byzantine/`)
  expect(decodeURIComponent(dressLink('Viking Age')!.url)).toContain('Viking Age clothing')
  expect(decodeURIComponent(dressLink('Hanfu (Chinese)')!.url)).toContain('Hanfu')
  expect(decodeURIComponent(dressLink('Early medieval')!.url)).toContain('Early medieval European dress')
  expect(dressLink('Medieval')?.site).toBe('Wikipedia')
  // Every address is one of the two sites, over https.
  for (const idea of DRESS_IDEAS) {
    const link = dressLink(idea)
    expect(link, idea).toBeTruthy()
    expect(link!.url, idea).toMatch(/^https:\/\/(fashionhistory\.fitnyc\.edu|en\.wikipedia\.org)\//)
  }
  // Words that name no period get no link.
  expect(dressLink('Grey wool, mended at the elbows')).toBeUndefined()
  expect(dressLink('')).toBeUndefined()
  expect(dressLink('Romantic and impractical')).toBeUndefined()
})

const pageOf = (id: string, more: Partial<Entity> = {}) => ({ id, name: id, type: 'npc', worldId: 'w', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

test('a person with no Dress wears what their people or their home does, and never a detail kept from players', () => {
  const house = pageOf('house', { type: 'faction', fields: [{ key: 'Dress', value: 'Tudor' }] })
  const town = pageOf('town', { type: 'location', fields: [{ key: 'Clothing', value: '1480s' }] })
  const inn = pageOf('inn', { type: 'location', parentId: 'town' })
  const order = pageOf('order', { type: 'faction', fields: [{ key: 'Dress', value: 'Byzantine', gm: true }] })
  const all = (...pages: Entity[]) => new Map(pages.map((p) => [p.id, p]))

  // Their own wins.
  const own = pageOf('a', { parentId: 'inn', fields: [{ key: 'House', value: 'house', to: 'house' }, { key: 'Dress', value: 'Rags' }] })
  expect(dressOf(own, all(own, house, town, inn), false)).toEqual({ detail: { key: 'Dress', value: 'Rags' } })
  // Then the first link detail whose page has one, before the place they are in.
  const tied = pageOf('b', { parentId: 'inn', fields: [{ key: 'Friend', value: 'inn', to: 'inn' }, { key: 'House', value: 'house', to: 'house' }] })
  expect(dressOf(tied, all(tied, house, town, inn), false)).toMatchObject({ detail: { value: 'Tudor' }, from: { id: 'house' } })
  // Then the nearest place above them that has one.
  const local = pageOf('c', { parentId: 'inn' })
  expect(dressOf(local, all(local, town, inn), false)).toMatchObject({ detail: { value: '1480s' }, from: { id: 'town' } })
  // A page the reader doesn't have lends nothing.
  expect(dressOf(tied, all(tied, inn), false)).toBeUndefined()
  // A Dress kept from players is the GM's alone, on the person and on the page it would come from.
  const sworn = pageOf('d', { fields: [{ key: 'Order', value: 'order', to: 'order' }] })
  expect(dressOf(sworn, all(sworn, order), false)).toMatchObject({ from: { id: 'order' } })
  expect(dressOf(sworn, all(sworn, order), true)).toBeUndefined()
  const secret = pageOf('e', { fields: [{ key: 'Dress', value: 'Tudor', gm: true }] })
  expect(dressOf(secret, all(secret), true)).toBeUndefined()
  // A link kept from players isn't followed for them either.
  const hidden = pageOf('f', { fields: [{ key: 'House', value: 'house', to: 'house', gm: true }] })
  expect(dressOf(hidden, all(hidden, house), true)).toBeUndefined()
  // A loop of places ends.
  const one = pageOf('one', { parentId: 'two' })
  const two = pageOf('two', { parentId: 'one' })
  expect(dressOf(one, all(one, two), false)).toBeUndefined()
})

test('the references belong to no game, so the fight list never takes one for a book of monsters', () => {
  const games = Object.values(SYSTEM_SOURCES).flat()
  for (const id of REFERENCE_SOURCES) expect(games, id).not.toContain(id)
  // The fight list reads a game's sources for monsters: none of the references may be among them.
  expect(sourcesFor('D&D 5e (2024)').map((s) => s.id)).not.toContain('wikipedia')
  const refs = referenceSources()
  expect(refs.map((s) => s.name)).toEqual(['Wikipedia', 'Beast lore', 'Real objects', 'The Medieval Bestiary', 'Fashion History Timeline', 'SCA College of Arms', 'Smithsonian 3D', 'Medieval Cookery'])
  // Wikipedia is read from its site, Beast lore comes with the app (tests/beasts.spec.ts), two museums and the Timeline are
  // asked live (tests/real-objects.spec.ts); the rest, and the Timeline too, open in a new tab with the search made.
  expect(refs.filter((s) => s.kind !== 'web').map((s) => s.id)).toEqual(['wikipedia', 'beasts', 'objects', 'fashion'])
  expect(refs.filter((s) => s.search).map((s) => s.id)).toEqual(['bestiary', 'fashion', 'heraldry', 'objects3d', 'cookery'])
  for (const s of refs.filter((x) => x.search)) expect(s.search!('green man'), s.id).toMatch(/^https:\/\/.*green(%20|\+)man/)
  expect(LOOKUP_HOSTS).toContain('https://en.wikipedia.org')
})

const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

test('Worldbuilding references search Wikipedia, keep an article with its credit, and link the other sites', async ({ page, world }) => {
  await page.route('https://en.wikipedia.org/w/api.php**', (route) => {
    const p = new URL(route.request().url()).searchParams
    expect(p.get('origin')).toBe('*')
    if (p.get('meta') === 'siteinfo')
      return route.fulfill(
        json({
          query: {
            general: { server: '//en.wikipedia.org', articlepath: '/wiki/$1' },
            rightsinfo: { url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.en', text: 'Creative Commons Attribution-Share Alike 4.0' },
          },
        }),
      )
    if (p.get('generator') === 'search')
      return route.fulfill(json({ query: { pages: [{ index: 1, title: 'Falconry', extract: 'Falconry is the hunting of wild animals by means of a trained bird of prey.' }] } }))
    if (p.get('action') === 'parse')
      return route.fulfill(json({ parse: { title: 'Falconry', displaytitle: 'Falconry', text: '<p><b>Falconry</b> is the hunting of wild animals in their natural state by means of a trained bird of prey.</p>' } }))
    return route.fulfill(json({}))
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = new Set(((await page.evaluate(() => new Promise<{ id: string }[]>((resolve) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    req.onsuccess = () => {
      const all = req.result.transaction('entities', 'readonly').objectStore('entities').getAll()
      all.onsuccess = () => resolve(all.result as { id: string }[])
    }
  }))) as { id: string }[]).map((e) => e.id))
  let madeId: string | undefined
  try {
    // A world with a game opens on its rules; the switch brings the references.
    await expect(page.getByRole('combobox', { name: 'Game' })).toBeVisible()
    const half = page.getByRole('group', { name: 'What to search' })
    await half.getByRole('button', { name: 'Worldbuilding references' }).click()
    await expect(page.getByRole('combobox', { name: 'Game' })).toHaveCount(0)
    const sites = page.getByRole('list', { name: 'Reference sites' })
    await expect(sites.getByRole('link')).toHaveText([/The Medieval Bestiary/, /Fashion History Timeline/, /SCA College of Arms/, /Smithsonian 3D/, /Medieval Cookery/])
    // With nothing typed each link opens the site; with words, its search for them.
    await expect(sites.getByRole('link', { name: /Medieval Cookery/ })).toHaveAttribute('href', 'https://www.medievalcookery.com')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('falconry')
    await expect(sites.getByRole('link', { name: /Medieval Cookery/ })).toHaveAttribute('href', 'https://www.medievalcookery.com/search/search.html?term=falconry&file=all')
    await expect(sites.getByRole('link', { name: /Fashion History Timeline/ })).toHaveAttribute('href', 'https://fashionhistory.fitnyc.edu/?s=falconry')
    await expect(sites.getByRole('link', { name: /The Medieval Bestiary/ })).toHaveAttribute('href', 'https://medievalbestiary.info/search.htm?q=falconry')
    for (const link of await sites.getByRole('link').all()) {
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noreferrer')
    }

    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await page.getByRole('button', { name: 'Falconry', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result).toContainText('trained bird of prey')
    await expect(result.getByRole('link', { name: 'Open on Wikipedia' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Falconry')
    await expect(result.getByRole('link', { name: 'Creative Commons Attribution-Share Alike 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/deed.en')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Falconry', level: 1 })).toBeVisible()
    const rows = (await page.evaluate(() => new Promise<Entity[]>((resolve) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      req.onsuccess = () => {
        const all = req.result.transaction('entities', 'readonly').objectStore('entities').getAll()
        all.onsuccess = () => resolve(all.result as Entity[])
      }
    }))) as Entity[]
    const kept = rows.find((e) => !before.has(e.id) && e.name === 'Falconry')!
    madeId = kept.id
    expect(kept.visibility).toBe('gm')
    expect(kept.body).toContain('on the Wikipedia, under [Creative Commons Attribution-Share Alike 4.0]')
    expect(kept.body).toContain('https://en.wikipedia.org/wiki/Falconry')

    // The Toolbox and search open the references by name.
    await open(page, `/w/${world.slug}/lookup?in=refs`)
    await expect(page.getByRole('list', { name: 'Reference sites' })).toBeVisible()
    await half.getByRole('button', { name: 'Rules for your game' }).click()
    await expect(page.getByRole('combobox', { name: 'Game' })).toBeVisible()
    await expect(page).not.toHaveURL(/in=refs/)

    // Players get the references too, to read: nothing they find is kept.
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await player.route('https://en.wikipedia.org/w/api.php**', (route) => route.fulfill(json({ query: { general: { server: '//en.wikipedia.org', articlepath: '/wiki/$1' }, pages: [{ index: 1, title: 'Falconry', extract: 'Hunting with birds.' }] }, parse: { title: 'Falconry', text: '<p>Hunting with birds.</p>' } })))
      await open(player, `/w/${world.slug}/lookup?in=refs`)
      await expect(player.getByRole('list', { name: 'Reference sites' }).getByRole('link')).toHaveCount(5)
      await player.getByRole('searchbox', { name: 'Look up' }).fill('falconry')
      await player.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
      await player.getByRole('button', { name: 'Falconry', exact: true }).click()
      await expect(player.locator('.lookup-result')).toContainText('Hunting with birds.')
      await expect(player.getByRole('button', { name: 'Make the page' })).toHaveCount(0)
    } finally {
      await player.close()
    }
  } finally {
    if (madeId) await putBack(page, 'entities', [[madeId, null]])
  }
})

test('Dress on a faction links to its period, and a person tied to the faction shows it too', async ({ page, world }) => {
  const concord = world.page('The Concord Houses')
  const sabe = world.page('Sabe Hallows')
  await open(page, `/w/${world.slug}`)
  const concordBefore = await getRecord(page, 'entities', concord.id)
  const sabeBefore = await getRecord(page, 'entities', sabe.id)
  try {
    await patchRecord(page, 'entities', concord.id, { visibility: 'players', fields: [...(concordBefore!.fields as Detail[]), { key: 'Dress', value: '1480s, Burgundian court' }] })
    await patchRecord(page, 'entities', sabe.id, { fields: [...(sabeBefore!.fields as Detail[]).filter((f) => !f.gm), { key: 'House', value: 'The Concord Houses', to: concord.id }] })

    await open(page, `/w/${world.slug}/p/${concord.id}`)
    const facts = page.locator('.facts').first()
    await expect(facts).toContainText('1480s, Burgundian court')
    const worn = facts.getByRole('link', { name: 'What was worn' })
    await expect(worn).toHaveAttribute('href', `${FIT}/1480-1489/`)
    await expect(worn).toHaveAttribute('target', '_blank')

    // The person has no Dress of their own: the faction's shows, saying whose it is.
    await open(page, `/w/${world.slug}/p/${sabe.id}`)
    const hers = page.locator('.facts .dress-from')
    await expect(hers).toContainText('1480s, Burgundian court')
    await expect(hers).toContainText('as in The Concord Houses')
    await expect(hers.getByRole('link', { name: 'What was worn' })).toHaveAttribute('href', `${FIT}/1480-1489/`)

    // The editor offers Dress with its periods, and the note with its tip.
    await open(page, `/w/${world.slug}/p/${sabe.id}?edit=1`)
    await page.getByRole('button', { name: '+ Dress' }).click()
    await expect(page.getByRole('button', { name: '+ Dress' })).toHaveCount(0)
    await expect(page.getByLabel('Dress: value')).toHaveAttribute('list', 'dress-ideas')
    expect(await page.locator('#dress-ideas option').count()).toBeGreaterThan(60)
    await expect(page.locator('.dress-note')).toContainText('name a period or a people')

    // A faction's editor points at a coat-of-arms maker.
    await open(page, `/w/${world.slug}/p/${concord.id}?edit=1`)
    await expect(page.locator('.arms-note').getByRole('link', { name: /Make one in Armoria/ })).toHaveAttribute('href', 'https://armoria.azgaarsfmg.com/')

    // Players: the same, from pages they can read. Locked, the faction's Dress reaches nobody else's page.
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/p/${sabe.id}`)
      await expect(player.locator('.facts .dress-from')).toContainText('as in The Concord Houses')
      await patchRecord(page, 'entities', concord.id, { fields: [...(concordBefore!.fields as Detail[]), { key: 'Dress', value: '1480s, Burgundian court', gm: true }] })
      await open(player, `/w/${world.slug}/p/${sabe.id}`)
      await expect(player.locator('.facts').first()).toBeVisible()
      await expect(player.locator('.facts .dress-from')).toHaveCount(0)
      await expect(player.locator('.facts').first()).not.toContainText('Burgundian')
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'entities', [
      [concord.id, concordBefore],
      [sabe.id, sabeBefore],
    ])
  }
})
