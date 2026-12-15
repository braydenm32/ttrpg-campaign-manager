import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { Detail, Entity } from '../src/db'
import { fashionAddress, readFashion } from '../src/lookup/fashionSearch'
import { LOOKUP_HOSTS } from '../src/lookup/sources'
import { fitted, isMuseumPicture, isSourceKey, metObject, museumPage, plain, readMet, readMetSearch, readSmithsonian, smithsonianObject, sourceLine, sourceLink, withSource } from '../src/realObjects'
import { SHELF, SHELVES, onShelf } from '../src/realObjectsShelf'

/**
 * “Find a real object” (The Met and Smithsonian 3D) and the live search of the Fashion History
 * Timeline, on a laptop. Every museum and the Timeline are answered here: nothing leaves the machine.
 *
 * Without a browser: what a museum sends is read as plain text and every address is built again from
 * an id of a fixed shape; a Source detail's words give back the museum's own page and nothing else;
 * the shelf is whole; the Timeline's answer keeps only its own articles and its own pictures.
 *
 * In the example world: a page's editor finds an object, copies its picture into the world and writes
 * its Source, and the page then links to the museum; Look it up keeps an object as a GM-only page,
 * shows players the museums' links only, and shows the Timeline's results as links that nothing can
 * be kept from, falling back to the plain link when the Timeline can't be asked. Each test puts back
 * what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const UUID = '547c78d1-620b-40c4-982e-01928870fef4'
const MET = 'https://www.metmuseum.org/art/collection/search/'
const VOYAGER = 'https://3d-api.si.edu/voyager/3d_package:'

test('what a museum sends is read as plain words, and every address is made again by rule', () => {
  // The Smithsonian: a row is a file of a model; each model once, only with a real id and a title.
  const rows = {
    rows: [
      { title: 'Kylix', content: { model_url: `3d_package:${UUID}`, uri: 'https://evil.example/thumb.jpg' } },
      { title: 'Kylix again', content: { model_url: `3d_package:${UUID}` } },
      { title: '<i>Canis</i> dirus &amp; <script>alert(1)</script>friends', content: { model_url: '3d_package:d8c62e5e-4ebc-11ea-b77f-2e728ce88125' } },
      { title: 'No id', content: { model_url: '3d_package:../../etc' } },
      { title: ': Detail View', content: { model_url: '3d_package:0b96ef57-e30b-4e78-a6cb-a2662c32e9f6' } },
      { title: '', content: { model_url: '3d_package:fcc69841-d8be-4103-be0f-143e374c9ce6' } },
      'nonsense',
    ],
  }
  const models = readSmithsonian(rows)
  expect(models.map((o) => o.title)).toEqual(['Kylix', 'Canis dirus & alert(1) friends'])
  // The picture's address is the app's own rule, never the one in the answer.
  expect(models[0].thumb).toBe(`https://3d-api.si.edu/content/document/3d_package:${UUID}/scene-image-thumb.jpg`)
  expect(models[0].pictures[0]).toBe(`https://3d-api.si.edu/content/document/3d_package:${UUID}/scene-image-medium.jpg`)
  expect(museumPage('si3d', UUID)).toBe(`${VOYAGER}${UUID}`)
  expect(museumPage('si3d', 'x')).toBeUndefined()
  expect(readSmithsonian(null)).toEqual([])
  expect(readSmithsonian({ rows: 'no' })).toEqual([])

  // The Met: only what it says is public domain, with a picture on its own picture server.
  const sword = {
    objectID: 27458,
    isPublicDomain: true,
    title: 'Sword',
    culture: 'Western European',
    objectDate: 'ca. 1450',
    creditLine: 'Gift of William H. Riggs, 1913',
    primaryImage: 'https://images.metmuseum.org/CRDImages/aa/original/LC-14_25_1096-002.jpg',
    primaryImageSmall: 'https://images.metmuseum.org/CRDImages/aa/web-large/LC-14_25_1096-002.jpg',
  }
  const read = readMet(sword)!
  expect(read).toMatchObject({ source: 'met', id: '27458', title: 'Sword', line: 'Western European, ca. 1450', credit: 'Gift of William H. Riggs, 1913' })
  expect(read.thumb).toBe('https://images.metmuseum.org/CRDImages/aa/web-large/LC-14_25_1096-002.jpg')
  expect(read.pictures).toEqual(['https://images.metmuseum.org/CRDImages/aa/original/LC-14_25_1096-002.jpg', 'https://images.metmuseum.org/CRDImages/aa/web-large/LC-14_25_1096-002.jpg'])
  expect(readMet({ ...sword, isPublicDomain: false })).toBeUndefined()
  expect(readMet({ ...sword, isPublicDomain: 'true' })).toBeUndefined()
  expect(readMet({ ...sword, primaryImageSmall: '' })).toBeUndefined()
  expect(readMet({ ...sword, primaryImageSmall: 'https://evil.example/CRDImages/aa/web-large/x.jpg' })).toBeUndefined()
  expect(readMet({ ...sword, primaryImageSmall: 'https://images.metmuseum.org/CRDImages/aa/web-large/../../x.jpg' })).toBeUndefined()
  expect(readMet({ ...sword, primaryImageSmall: 'https://images.metmuseum.org/CRDImages/aa/web-large/x.jpg?next=https://evil.example' })).toBeUndefined()
  expect(readMet({ ...sword, objectID: '27458/../../1' })).toBeUndefined()
  expect(readMet({ ...sword, title: '<b>Sword</b>\u202e of &quot;kings&quot;' })?.title).toBe('Sword of "kings"')
  // Numbered marks become their characters (a curly quote stays one); a tag never comes back out of them.
  expect(plain('a man&#8217;s body, 1480&#8211;1489&#x2026; &#60;b&#62;x&#60;/b&#62; &lt;i&gt; &#0; &#99999999;')).toBe('a man’s body, 1480–1489… b x /b i')
  // Half of a character pair by itself is dropped, and a long name is cut between characters, never through one.
  expect(plain('a&#xD800;b&#57343;c')).toBe('a b c')
  expect(plain('ab' + String.fromCharCode(0xd83d) + 'cd')).toBe('abcd')
  expect(plain('🗡'.repeat(200))).toBe(`${'🗡'.repeat(139)}…`)
  // A name with a space or an accent is sent as the address needs it.
  expect(readMet({ ...sword, primaryImageSmall: 'https://images.metmuseum.org/CRDImages/cl/web-large/cdi 65-123s1.jpg' })?.thumb).toBe('https://images.metmuseum.org/CRDImages/cl/web-large/cdi%2065-123s1.jpg')
  expect(readMetSearch({ total: 3, objectIDs: [1, '22', 'x', -4, 0] })).toEqual({ ids: ['1', '22'], total: 3 })
  expect(readMetSearch({ total: 0, objectIDs: null })).toEqual({ ids: [], total: 0 })
  expect(museumPage('met', '27458')).toBe(`${MET}27458`)
  expect(museumPage('met', '27458?x')).toBeUndefined()

  expect(plain('  a\n\tb  ')).toBe('a b')
  expect(plain(7)).toBe('')
  expect(plain('x'.repeat(300)).length).toBe(140)

  // Only the two museums' picture servers, spelt the app's way, are ever fetched.
  expect(isMuseumPicture(read.pictures[0])).toBe(true)
  expect(isMuseumPicture(models[0].pictures[0])).toBe(true)
  expect(isMuseumPicture('https://images.metmuseum.org.evil.example/CRDImages/aa/original/x.jpg')).toBe(false)
  expect(isMuseumPicture('https://images.metmuseum.org/CRDImages/aa/original/x.jpg?to=1')).toBe(false)
  expect(isMuseumPicture('https://images.metmuseum.org/other/x.jpg')).toBe(false)
  expect(isMuseumPicture(`https://3d-api.si.edu/content/document/3d_package:${UUID}/model.glb`)).toBe(false)
  expect(isMuseumPicture('http://images.metmuseum.org/CRDImages/aa/original/x.jpg')).toBe(false)

  expect(fitted(4000, 2000)).toEqual({ width: 1280, height: 640 })
  expect(fitted(900, 1800)).toEqual({ width: 640, height: 1280 })
  expect(fitted(326, 625)).toEqual({ width: 326, height: 625 })
})

test('a Source detail says where a picture came from, and links only to the museum’s own page', () => {
  const sword = metObject('27458', 'Sword', 'aa/web-large/LC-14_25_1096-002.jpg', 'Western European, ca. 1450', 'Gift of William H. Riggs, 1913')!
  const kylix = smithsonianObject(UUID, 'Kylix')!
  expect(sourceLine(sword)).toBe(`Sword, Western European, ca. 1450. The Metropolitan Museum of Art, Gift of William H. Riggs, 1913 (public domain, CC0). ${MET}27458`)
  expect(sourceLine(kylix)).toBe(`Kylix. Smithsonian Institution (public domain, CC0). ${VOYAGER}${UUID}`)

  expect(sourceLink(sourceLine(sword))).toEqual({
    url: `${MET}27458`,
    label: 'See it at the Met',
    museum: 'met',
    words: 'Sword, Western European, ca. 1450. The Metropolitan Museum of Art, Gift of William H. Riggs, 1913 (public domain, CC0).',
  })
  expect(sourceLink(sourceLine(kylix))).toMatchObject({ url: `${VOYAGER}${UUID}`, label: 'Open in 3D', museum: 'si3d', words: 'Kylix. Smithsonian Institution (public domain, CC0).' })
  // The GM's own words round it are kept; the link is still the museum's.
  expect(sourceLink(`Found by Dana: ${MET}27458 (thanks!)`)).toMatchObject({ url: `${MET}27458`, words: 'Found by Dana: (thanks!)' })
  // Anything else stays plain words.
  for (const words of [
    '',
    'The court painter',
    'https://example.com/art/collection/search/27458',
    'https://www.metmuseum.org.evil.example/art/collection/search/27458',
    'http://www.metmuseum.org/art/collection/search/27458',
    'https://www.metmuseum.org/art/collection/search/27458/../../../login',
    'https://www.metmuseum.org/art/collection/search/abc',
    `https://3d-api.si.edu/voyager/3d_package:${UUID}/../x`,
    'https://3d-api.si.edu/voyager/3d_package:not-a-model',
    `javascript:alert(1)//${MET}`,
  ])
    expect(sourceLink(words), words).toBeUndefined()

  expect(isSourceKey('Source')).toBe(true)
  expect(isSourceKey(' picture source ')).toBe(true)
  expect(isSourceKey('Resource')).toBe(false)
  expect(isSourceKey('Sources of income')).toBe(false)

  // On a page: added once, an older museum line replaced, the GM's own Source left alone.
  const make = (key: string, value: string): Detail => ({ key, value })
  const first = withSource<Detail>([{ key: 'Weight', value: '3 lb' }], sword, make)
  expect(first).toEqual([{ key: 'Weight', value: '3 lb' }, { key: 'Source', value: sourceLine(sword) }])
  const second = withSource(first, kylix, make)
  expect(second).toEqual([{ key: 'Weight', value: '3 lb' }, { key: 'Source', value: sourceLine(kylix) }])
  // A new line carries nothing of the old one but its lock.
  const linked = withSource<Detail>([{ key: 'Source', value: sourceLine(sword), to: 'page-1', gm: true }], kylix, make)
  expect(linked).toEqual([{ key: 'Source', value: sourceLine(kylix), gm: true }])
  const own = withSource<Detail>([{ key: 'Source', value: 'Drawn by my sister', gm: true }], sword, make)
  expect(own).toEqual([{ key: 'Source', value: 'Drawn by my sister', gm: true }, { key: 'Source', value: sourceLine(sword) }])
})

test('the shelf is whole: about a hundred objects, each one once, every address a museum’s', () => {
  expect(SHELF.length).toBeGreaterThanOrEqual(100)
  expect(new Set(SHELF.map((o) => `${o.source}:${o.id}`)).size).toBe(SHELF.length)
  for (const [id, name] of SHELVES) expect(onShelf(id).length, name).toBeGreaterThanOrEqual(5)
  for (const o of SHELF) {
    expect(o.title, o.id).toBeTruthy()
    expect(isMuseumPicture(o.thumb), o.thumb).toBe(true)
    for (const p of o.pictures) expect(isMuseumPicture(p), p).toBe(true)
    expect(museumPage(o.source, o.id), o.id).toBeTruthy()
    expect(sourceLink(sourceLine(o))?.url, o.id).toBe(museumPage(o.source, o.id))
  }
  // Both museums are on it, and the app may ask both (and the Timeline) under its security policy (tests/csp.spec.ts).
  expect(SHELF.some((o) => o.source === 'met') && SHELF.some((o) => o.source === 'si3d')).toBe(true)
  for (const host of ['https://3d-api.si.edu', 'https://collectionapi.metmuseum.org', 'https://images.metmuseum.org', 'https://fashionhistory.fitnyc.edu']) expect(LOOKUP_HOSTS).toContain(host)
})

const FIT = 'https://fashionhistory.fitnyc.edu'
const post = (more: Record<string, unknown>) => ({
  id: 1,
  link: `${FIT}/houppelande/`,
  title: { rendered: 'houppelande' },
  excerpt: { rendered: '<p>A voluminous outer garment of the late 14th and 15th centuries&#8230;</p>' },
  categories: [29, 37],
  _embedded: { 'wp:featuredmedia': [{ media_details: { sizes: { thumbnail: { source_url: `${FIT}/wp-content/uploads/2018/08/houppelande-150x150.jpg` } } } }] },
  ...more,
})

test('the Timeline’s answer keeps only its own articles, as plain words, and its own pictures', () => {
  const hits = readFashion([
    post({}),
    post({ link: 'https://evil.example/houppelande/', title: { rendered: 'Elsewhere' } }),
    post({ link: `${FIT}/1480-1489/`, title: { rendered: '1480&#8211;1489 <script>x</script>' }, categories: [39], excerpt: { rendered: '[et_pb_section fb_built="1"]code' }, _embedded: undefined }),
    post({ link: `${FIT}/doublet/`, title: { rendered: 'doublet' }, categories: [], _embedded: { 'wp:featuredmedia': [{ media_details: { sizes: { thumbnail: { source_url: 'https://evil.example/wp-content/uploads/x.jpg' }, medium: { source_url: `${FIT}/wp-content/uploads/2017/doublet-440x264.jpg` } } } }] } }),
    post({ link: `${FIT}/"onmouseover="x`, title: { rendered: 'Bad address' } }),
    post({ link: `${FIT}/hose/`, title: { rendered: 'hose' }, _embedded: { 'wp:featuredmedia': [{ media_details: { sizes: { thumbnail: { source_url: `${FIT}/wp-content/uploads/%2e%2e/%2E%2E/x.jpg` }, medium: { source_url: `${FIT}/wp-content/uploads/../x.jpg` } } } }] } }),
    post({ title: { rendered: '' } }),
    'nonsense',
  ])
  expect(hits).toEqual([
    { title: 'houppelande', kind: 'Dictionary', line: 'A voluminous outer garment of the late 14th and 15th centuries…', url: `${FIT}/houppelande/`, thumb: `${FIT}/wp-content/uploads/2018/08/houppelande-150x150.jpg` },
    { title: '1480–1489 x', kind: 'A decade', line: '', url: `${FIT}/1480-1489/`, thumb: undefined },
    { title: 'doublet', kind: 'Article', line: 'A voluminous outer garment of the late 14th and 15th centuries…', url: `${FIT}/doublet/`, thumb: `${FIT}/wp-content/uploads/2017/doublet-440x264.jpg` },
    { title: 'hose', kind: 'Dictionary', line: 'A voluminous outer garment of the late 14th and 15th centuries…', url: `${FIT}/hose/`, thumb: undefined },
  ])
  expect(readFashion({ code: 'rest_no_route' })).toEqual([])
  const address = new URL(fashionAddress('  cloth of   gold '))
  expect(address.origin + address.pathname).toBe(`${FIT}/wp-json/wp/v2/posts`)
  expect(address.searchParams.get('search')).toBe('cloth of gold')
})

/** A real, tiny picture (a PNG of one dot), for every picture a test is asked for. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
const picture = () => ({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG })

/** The two museums, answered here. What was asked of them is kept, to check the words sent. */
async function museums(page: Page) {
  const asked: string[] = []
  await page.route('https://images.metmuseum.org/**', (route) => route.fulfill(picture()))
  await page.route('https://3d-api.si.edu/content/**', (route) => route.fulfill(picture()))
  await page.route('https://collectionapi.metmuseum.org/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.href)
    if (url.pathname.endsWith('/v1.1/search')) return route.fulfill(json({ total: 3, objectIDs: [111, 222, 333] }))
    const id = url.pathname.split('/').pop()
    if (id === '333') return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
    return route.fulfill(
      json({
        objectID: Number(id),
        isPublicDomain: id !== '222',
        title: id === '111' ? 'Chalice of the <i>Test</i>' : id === '222' ? 'Not free to use' : 'Sword',
        culture: 'German',
        objectDate: 'ca. 1230–50',
        creditLine: 'Gift of the Testers, 1900',
        primaryImageSmall: `https://images.metmuseum.org/CRDImages/cl/web-large/DP${id}.jpg`,
      }),
    )
  })
  await page.route('https://3d-api.si.edu/api/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill(json({ rowCount: 1, rows: [{ title: 'Tusk of the Test', content: { model_url: `3d_package:${UUID}`, file_type: 'jpg' } }] }))
  })
  return asked
}

const rowsOf = (page: Page, table: string) =>
  page.evaluate(
    (t) =>
      new Promise<Row[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction(t, 'readonly').objectStore(t).getAll()
          all.onsuccess = () => resolve(all.result as Row[])
        }
      }),
    table,
  )

test('a page’s editor finds a real object: its picture is copied in, its Source written, and the page links to the museum', async ({ page, world }) => {
  const asked = await museums(page)
  const receipt = world.page('An Ardmere Receipt')
  await open(page, `/w/${world.slug}/p/${receipt.id}?edit=1`)
  const before = await getRecord(page, 'entities', receipt.id)
  const assetsBefore = new Set((await rowsOf(page, 'assets')).map((a) => a.id))
  try {
    await page.getByRole('button', { name: 'Find a real object' }).click()
    const dialog = page.getByRole('dialog', { name: 'Find a real object' })
    // Before anything is typed: the shelf, a group at a time.
    const shelf = dialog.getByRole('list', { name: 'On the shelf' })
    await expect(shelf.getByRole('listitem').first()).toBeVisible()
    expect(await shelf.getByRole('listitem').count()).toBeGreaterThan(10)
    await dialog.getByRole('group', { name: 'The shelf' }).getByRole('button', { name: 'Bones and shells' }).click()
    await expect(shelf.getByRole('link', { name: /^Open in 3D: Kylix/ })).toHaveCount(0)
    await expect(shelf.getByRole('link', { name: /^Open in 3D/ }).first()).toHaveAttribute('href', /^https:\/\/3d-api\.si\.edu\/voyager\/3d_package:[0-9a-f-]{36}$/)
    expect(asked).toEqual([])

    // A search asks the museum picked, with the words typed and nothing else; Enter never saves the page.
    await dialog.getByRole('searchbox', { name: 'Search The Met' }).fill('chalice')
    await dialog.getByRole('searchbox', { name: 'Search The Met' }).press('Enter')
    const found = dialog.getByRole('list', { name: 'Found at The Met' })
    // Only the object The Met says is free to use is listed: not the one that isn't, nor the one it no longer has.
    await expect(found.getByRole('listitem')).toHaveCount(1)
    await expect(found).toContainText('Chalice of the Test')
    await expect(found).toContainText('German, ca. 1230–50 · The Met')
    await expect(page.getByRole('dialog', { name: 'Find a real object' })).toBeVisible()
    const search = new URL(asked[0])
    expect(search.origin + search.pathname).toBe('https://collectionapi.metmuseum.org/public/collection/v1.1/search')
    expect(Object.fromEntries(search.searchParams)).toEqual({ q: 'chalice', hasImages: 'true', isPublicDomain: 'true', limit: '12', offset: '0' })
    const link = found.getByRole('link', { name: /^See it at the Met: Chalice of the Test/ })
    await expect(link).toHaveAttribute('href', `${MET}111`)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noreferrer')

    await found.getByRole('button', { name: 'Use this picture: Chalice of the Test' }).click()
    await expect(dialog).toHaveCount(0)
    const line = `Chalice of the Test, German, ca. 1230–50. The Metropolitan Museum of Art, Gift of the Testers, 1900 (public domain, CC0). ${MET}111`
    await expect(page.getByLabel('Source: value')).toHaveValue(line)
    // Nothing is on the page until it is saved.
    expect((await getRecord(page, 'entities', receipt.id))!.imageId).toBe(before!.imageId)
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()

    const facts = page.locator('.facts').first()
    await expect(facts).toContainText('Chalice of the Test, German, ca. 1230–50. The Metropolitan Museum of Art, Gift of the Testers, 1900 (public domain, CC0).')
    await expect(facts).not.toContainText('https://')
    const out = facts.getByRole('link', { name: 'See it at the Met' })
    await expect(out).toHaveAttribute('href', `${MET}111`)
    await expect(out).toHaveAttribute('target', '_blank')

    const after = (await getRecord(page, 'entities', receipt.id)) as unknown as Entity
    expect(after.fields.find((f) => f.key === 'Source')).toEqual({ key: 'Source', value: line })
    const made = (await rowsOf(page, 'assets')).filter((a) => !assetsBefore.has(a.id))
    expect(made).toHaveLength(1)
    // The copy is a file of the world like any upload: GM only by itself, shown with the page.
    expect(made[0]).toMatchObject({ id: after.imageId, name: 'Chalice of the Test (The Met)', mime: 'image/png', visibility: 'gm', tags: ['An Ardmere Receipt', 'museum'] })

    // Players get the words and the link with the page (the receipt is a page they can read).
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/p/${receipt.id}`)
      await expect(player.locator('.facts').first().getByRole('link', { name: 'See it at the Met' })).toHaveAttribute('href', `${MET}111`)
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'entities', [[receipt.id, before]])
    await putBack(
      page,
      'assets',
      (await rowsOf(page, 'assets')).filter((a) => !assetsBefore.has(a.id)).map((a) => [a.id, null]),
    )
  }
})

test('Look it up keeps a real object as a GM-only page; players only get the museums’ links', async ({ page, world }) => {
  const asked = await museums(page)
  await open(page, `/w/${world.slug}/lookup?in=refs&from=objects`)
  const pagesBefore = new Set((await rowsOf(page, 'entities')).map((e) => e.id))
  const assetsBefore = new Set((await rowsOf(page, 'assets')).map((a) => a.id))
  try {
    await expect(page.getByRole('group', { name: 'Where to look' }).getByRole('button')).toHaveText(['Wikipedia', 'Beast lore', 'Real objects', 'Fashion History Timeline'])
    // Its own search box takes the place of Look it up's.
    await expect(page.getByRole('searchbox', { name: 'Look up' })).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'On the shelf' }).getByRole('listitem').first()).toBeVisible()
    await expect(page.locator('.object-note')).toContainText('isn’t connected to either museum')

    await page.getByRole('group', { name: 'Which museum to search' }).getByRole('button', { name: 'Smithsonian 3D' }).click()
    await page.getByRole('searchbox', { name: 'Search Smithsonian 3D' }).fill('tusk')
    await page.locator('.object-search').getByRole('button', { name: 'Search' }).click()
    const found = page.getByRole('list', { name: 'Found at Smithsonian 3D' })
    await expect(found.getByRole('listitem')).toHaveCount(1)
    const search = new URL(asked[0])
    expect(search.origin + search.pathname).toBe('https://3d-api.si.edu/api/v1.0/content/file/search')
    expect(search.searchParams.get('q')).toBe('tusk')
    await expect(found.getByRole('link', { name: /^Open in 3D: Tusk of the Test/ })).toHaveAttribute('href', `${VOYAGER}${UUID}`)

    await found.getByRole('button', { name: 'Keep as a page: Tusk of the Test' }).click()
    await expect(page.getByRole('heading', { name: 'Tusk of the Test', level: 1 })).toBeVisible()
    await expect(page.locator('.facts').first().getByRole('link', { name: 'Open in 3D' })).toHaveAttribute('href', `${VOYAGER}${UUID}`)
    const kept = ((await rowsOf(page, 'entities')) as unknown as Entity[]).find((e) => !pagesBefore.has(e.id))!
    expect(kept).toMatchObject({ name: 'Tusk of the Test', type: 'item', visibility: 'gm', fields: [{ key: 'Source', value: `Tusk of the Test. Smithsonian Institution (public domain, CC0). ${VOYAGER}${UUID}` }] })
    expect(kept.imageId).toBeTruthy()
    // Only the picture was fetched: never the model.
    expect(asked.some((u) => /\.glb|file_type=glb/.test(u))).toBe(false)

    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await museums(player)
      await open(player, `/w/${world.slug}/lookup?in=refs&from=objects`)
      const shelf = player.getByRole('list', { name: 'On the shelf' })
      await expect(shelf.getByRole('listitem').first()).toBeVisible()
      await expect(shelf.getByRole('link', { name: /^See it at the Met/ }).first()).toHaveAttribute('href', /^https:\/\/www\.metmuseum\.org\/art\/collection\/search\/\d+$/)
      await expect(player.getByRole('button', { name: /^Keep as a page/ })).toHaveCount(0)
    } finally {
      await player.close()
    }
  } finally {
    await putBack(
      page,
      'entities',
      (await rowsOf(page, 'entities')).filter((e) => !pagesBefore.has(e.id)).map((e) => [e.id, null]),
    )
    await putBack(
      page,
      'assets',
      (await rowsOf(page, 'assets')).filter((a) => !assetsBefore.has(a.id)).map((a) => [a.id, null]),
    )
  }
})

test('the Fashion History Timeline is searched live: links with a small picture, nothing to keep, and the plain link when it can’t be asked', async ({ page, world }) => {
  let fail = false
  const asked: string[] = []
  await page.route(`${FIT}/wp-content/**`, (route) => route.fulfill(picture()))
  await page.route(`${FIT}/wp-json/**`, (route) => {
    asked.push(route.request().url())
    if (fail) return route.abort()
    return route.fulfill(json([post({}), post({ link: 'https://evil.example/', title: { rendered: 'Elsewhere' } }), post({ link: `${FIT}/1480-1489/`, title: { rendered: '1480-1489' }, categories: [39] })]))
  })
  await open(page, `/w/${world.slug}/lookup?in=refs&from=fashion`)
  await expect(page.getByRole('group', { name: 'Where to look' }).getByRole('button', { name: 'Fashion History Timeline' })).toHaveClass(/on/)
  await page.getByRole('searchbox', { name: 'Look up' }).fill('houppelande')
  await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
  const results = page.getByRole('list', { name: 'Results' })
  await expect(results.getByRole('link')).toHaveCount(2)
  const first = results.getByRole('link').first()
  await expect(first).toContainText('houppelande')
  await expect(first).toContainText('Dictionary · A voluminous outer garment')
  await expect(first).toHaveAttribute('href', `${FIT}/houppelande/`)
  await expect(first).toHaveAttribute('target', '_blank')
  await expect(first).toHaveAttribute('rel', 'noreferrer')
  await expect(first.locator('img')).toHaveAttribute('src', `${FIT}/wp-content/uploads/2018/08/houppelande-150x150.jpg`)
  await expect(results.getByRole('link').nth(1)).toHaveAttribute('href', `${FIT}/1480-1489/`)
  expect(new URL(asked[0]).searchParams.get('search')).toBe('houppelande')
  // Nothing of the Timeline's can be kept as a page, and the plain link is still there.
  await expect(page.getByRole('button', { name: 'Make the page' })).toHaveCount(0)
  await expect(results.getByRole('button')).toHaveCount(0)
  await expect(page.locator('.lookup-links').getByRole('link', { name: /Fashion History Timeline/ })).toHaveAttribute('href', `${FIT}/?s=houppelande`)

  // Where the Timeline can't be asked (the Mac and iPhone apps, or offline), the search is one tap away on its own site.
  fail = true
  await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
  const error = page.locator('p.error')
  await expect(error).toContainText('Couldn’t reach Fashion History Timeline')
  await expect(error.getByRole('link', { name: /Search Fashion History Timeline on its own site/ })).toHaveAttribute('href', `${FIT}/?s=houppelande`)
})

test('when the museums’ pictures don’t come the finder says so, and “try again” brings them', async ({ page, world }) => {
  let down = true
  await page.route('https://images.metmuseum.org/**', (route) => (down ? route.abort() : route.fulfill(picture())))
  await page.route('https://3d-api.si.edu/content/**', (route) => (down ? route.abort() : route.fulfill(picture())))
  await open(page, `/w/${world.slug}/lookup?in=refs&from=objects`)
  const finder = page.locator('.object-finder')
  await expect(finder.locator('.empty')).toContainText('The pictures didn’t come')
  await expect(page.getByRole('list', { name: 'On the shelf' })).toHaveCount(0)
  // The plain links beside it carry no words while the finder's own box is the one on screen.
  await expect(page.locator('.lookup-links').getByRole('link', { name: /Medieval Cookery/ })).toHaveAttribute('href', 'https://www.medievalcookery.com')
  down = false
  await finder.getByRole('button', { name: 'try again' }).click()
  await expect(page.getByRole('list', { name: 'On the shelf' }).getByRole('listitem').first()).toBeVisible()
  await expect(finder.locator('.empty')).toHaveCount(0)
})
