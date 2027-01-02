import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * What was taken away in question 29 (December 2026), where no other file has it: characters from D&D
 * Beyond are not read in the iPhone and iPad app (and are everywhere else); the web of everyone draws
 * the 150 with the most links first, with a button for all; a keepsake leaves out a part with nothing
 * in it, and one of a few lines shares a page. The rest: the players' Questions page (small.spec.ts),
 * their More page (frame, nav), All tools and Export or print on a map (phone, map-toolbar, livemap,
 * map-extras), the Table screen button on a phone (live-room).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36'

/** The page as one of the apps, or a browser, on a phone. */
async function on(page: Page, ua: string, app: boolean) {
  await page.addInitScript(
    ({ ua, app }) => {
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua })
      if (app) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1, unregisterCallback: () => {}, convertFileSrc: (p: string) => p, invoke: async () => null }
    },
    { ua, app },
  )
}

const BEYOND = { success: true, data: { name: 'Import Test Beyond', stats: [], classes: [] } }

for (const [name, ua, app, reads] of [
  ['the iPhone app', IPHONE, true, false],
  ['Safari on an iPhone', IPHONE, false, true],
  ['the Android app', ANDROID, true, true],
] as const)
  test(`characters from D&D Beyond: ${name} ${reads ? 'reads them' : 'says where to bring one in instead'}`, async ({ page, world }) => {
    const asked: string[] = []
    page.on('request', (r) => r.url().includes('dndbeyond') && asked.push(r.url()))
    await on(page, ua, app)
    // (the apps keep their addresses after a #)
    await page.goto(`${app ? '/#' : ''}/w/${world.slug}/settings?tab=data&at=import`)
    await page.getByRole('button', { name: 'Import character sheet' }).click()
    const box = page.getByRole('dialog', { name: 'Import a character sheet' })
    await expect(box.getByRole('heading', { name: 'A share link' })).toBeVisible()
    await expect(box.getByText('D&D Beyond')).toHaveCount(reads ? 3 : 0)
    await expect(box.getByRole('listitem').filter({ hasText: 'Pathbuilder' })).toHaveCount(1)
    await expect(page.locator('main').getByText('D&D Beyond')).toHaveCount(reads ? 1 : 0)
    // Its help tip too.
    await box.locator('.help-button').first().click()
    await expect(page.locator('.help-bubble')).toContainText('Bring a character in')
    if (await page.locator('.help-bubble').getByText('More').count()) await page.locator('.help-bubble').getByText('More').first().click()
    await expect(page.locator('.help-bubble').getByText('D&D Beyond')).toHaveCount(reads ? 1 : 0)
    await page.keyboard.press('Escape')

    await box.locator('form.row input').fill('https://www.dndbeyond.com/characters/12345678')
    await box.getByRole('button', { name: 'Fetch' }).click()
    if (reads) await expect.poll(() => asked.length).toBeGreaterThan(0)
    else {
      await expect(box.getByRole('alert')).toContainText('Bring it in at wardedatlas.com in a browser')
      expect(asked).toEqual([])
    }
    // The file saved from the same address goes the same way.
    await box.locator('input[type=file]').setInputFiles({ name: 'hero.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(BEYOND)) })
    if (reads) await expect(box.getByText('Import Test Beyond')).toBeVisible()
    else await expect(box.getByRole('alert')).toContainText('This app can’t read a character from D&D Beyond.')
  })

test('Show everyone draws the 150 with the most links first, and all of them when asked', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  await open(page, w)
  // Two hundred people more, each tied to one of ten; the ten to one another.
  const now = Date.now()
  const person = (i: number, relations: unknown[]): [string, Row] => [
    `cut-p${i}`,
    { id: `cut-p${i}`, worldId: world.id, type: 'npc', name: `Zz Person ${i}`, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now, relations } as unknown as Row,
  ]
  const rows = Array.from({ length: 200 }, (_, i) => person(i, [{ id: `cut-r${i}`, to: `cut-p${i < 10 ? (i + 1) % 10 : i % 10}`, kind: 'knows' }]))
  await putBack(page, 'entities', rows)
  try {
    await open(page, `${w}/web?focus=all`)
    const nodes = page.locator('.web-graph .web-node')
    const few = page.locator('.web-few')
    await expect(few).toContainText('with the most links are drawn, of ')
    const drawn = await nodes.count()
    expect(drawn).toBeGreaterThan(100)
    expect(drawn).toBeLessThanOrEqual(150)
    await expect(few).toContainText(`The ${drawn} with`)
    // The ones everybody is tied to are among them.
    await expect(nodes.filter({ hasText: /^Zz Person 5Zz/ })).toHaveCount(1)
    await few.getByRole('button', { name: /^Show all \d+/ }).click()
    await expect.poll(() => nodes.count()).toBeGreaterThan(200)
    expect(here(page)).toContain('everyone=1')
    await few.getByRole('button', { name: 'Show the best-connected' }).click()
    await expect.poll(() => nodes.count()).toBe(drawn)
    // Around one person there is nothing to cut.
    await open(page, `${w}/web?focus=cut-p5`)
    await expect(nodes.first()).toBeVisible()
    await expect(few).toHaveCount(0)
  } finally {
    await putBack(page, 'entities', rows.map(([id]) => [id, null] as [string, null]))
  }
})

test('a keepsake leaves out the parts with nothing in them, and a short one shares a page', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const id = 'cut-camp'
  const now = Date.now()
  await setView(page, world, 'gm')
  await open(page, w)
  await putBack(page, 'campaigns', [[id, { id, worldId: world.id, name: 'Zz Not Played', system: '', description: '', status: 'finished', createdAt: now, storySoFar: 'It began in the rain.' } as unknown as Row]])
  // The pages of a world count as met only when a session has them: hide the finished quests, which count for everyone.
  const quests = world.dump.entities.filter((e) => e.type === 'quest')
  const were: [string, Row | null][] = []
  for (const q of quests) were.push([q.id, (await getRecord(page, 'entities', q.id)) as Row]), await patchRecord(page, 'entities', q.id, { questStatus: 'open' })
  try {
    await open(page, `${w}/print/k/${id}`)
    const book = page.locator('.keepsake')
    await expect(book.getByRole('heading', { name: 'Zz Not Played', level: 1 })).toBeVisible()
    await expect(book).toContainText('It began in the rain.')
    await expect(book.getByRole('heading', { name: 'By the numbers' })).toHaveCount(0)
    await expect(book.getByRole('heading', { name: 'Session by session' })).toHaveCount(0)
    // One session, with an award: a few numbers, which go under the title on paper, and the award under the session.
    await putBack(page, 'sessions', [['cut-s1', { id: 'cut-s1', worldId: world.id, campaignId: id, number: 1, title: 'The Rain', date: '', visibility: 'players', recap: 'We got wet.', notes: '', entityIds: [], highlights: [{ id: 'h', kind: 'award', text: 'Wettest', who: 'Fennick' }], createdAt: now, updatedAt: now } as unknown as Row]])
    // (written behind the app's back, so opened again rather than waited for)
    await open(page, `${w}/print/k/${id}`)
    await expect(book.getByRole('heading', { name: 'By the numbers' })).toBeVisible()
    await page.emulateMedia({ media: 'print' })
    const starts = (name: string) => book.locator('.print-book-chapter', { has: page.getByRole('heading', { name, level: 2 }) }).evaluate((el) => getComputedStyle(el).breakBefore)
    expect(await starts('By the numbers')).toBe('auto')
    expect(await starts('The awards')).toBe('auto')
    expect(await starts('Session by session')).toBe('page')
  } finally {
    await page.emulateMedia({ media: null })
    await putBack(page, 'sessions', [['cut-s1', null]])
    await putBack(page, 'campaigns', [[id, null]])
    await putBack(page, 'entities', were)
  }
})
