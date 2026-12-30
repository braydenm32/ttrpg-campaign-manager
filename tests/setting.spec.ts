import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser } from '@playwright/test'
import { expect, open, test, type Page } from './fixtures'
import { PORT } from './lib/server'
import { parseExampleFiles } from '../src/example/parse'

/**
 * Meridew, the example setting with no game in it (worlds/meridew), on a laptop.
 *
 * Without a browser: a world file with no campaign is read as a world with none, sessions in such a
 * world are a mistake, and the sheet in world.md turns plainly written details into links, dates and
 * ticks (and says so when a link names no page).
 *
 * In the browser: its book on the shelf opens it at its Start Here tour as a worldbuilding world (no
 * Session area, History but no Campaign, Public and Private on the page itself), beside Vael Ardith
 * rather than instead of it; the table of places has the sheet's columns with a link in one; the
 * timeline draws its lasting events as bars; the vale's map has its layers and its time bar, and
 * going back in time changes who rules; and as a reader, the Private page, the Private passage, the
 * Secrets layer and a pin kept secret on a Public page are all gone.
 */

test.skip(({ device }) => device !== 'laptop', 'the same screens on a phone are checked for every world by screens.spec.ts')

const WORLD = `---
version: 1
name: Tiny Vale
calendar:
  preset: custom
  months:
    - { name: Blossom, days: 36 }
    - { name: Clover, days: 36 }
  weekdays: [ Dawnday ]
  era: AH
  today: 12 Clover 412
sheets:
  location:
    - heading: At a glance
    - { name: Kind, kind: pick, options: [ Town, Village ] }
    - { name: Realm, kind: link, of: faction }
    - { name: Founded, kind: date }
    - { name: Still lived in, kind: check }
    - { name: Empty, kind: check }
---
`
const page_ = (settings: string, text = 'Words.') => `---\n${settings}\n---\n\n${text}\n`

test('a world file with no campaign and a sheet: details become links, dates and ticks', () => {
  const read = parseExampleFiles(
    {
      'world.md': WORLD,
      'realms/moot.md': page_('type: faction\nname: The Moot\nplayers: true'),
      'places/combe.md': page_('type: location\nname: Combe\nplayers: true\nfields:\n  Kind: Town\n  Realm: The Moot\n  Founded: 1 Blossom 1\n  Still lived in: yes\n  Empty: no\n  Hearths: 900'),
      'places/skep.md': page_('type: location\nname: Skepstead\nplayers: true\nfields:\n  Kind: Hamlet\n  Realm: The Nobody\n  Founded: about the year 40'),
    },
    [],
  )
  expect(read.problems.filter((p) => p.level === 'error')).toEqual([])
  expect(read.content.world.campaign).toBeUndefined()
  expect(read.content.sessions).toEqual([])
  expect(read.content.world.sheets?.location.map((f) => f.kind)).toEqual(['heading', 'pick', 'link', 'date', 'check', 'check'])
  const combe = read.content.pages.find((p) => p.key === 'combe')!
  expect(combe.fields).toEqual([
    { key: 'Kind', value: 'Town' },
    { key: 'Realm', value: 'The Moot', to: 'moot' },
    // months count from 1 here; the loader turns them into the app's own (from 0) with the page ids
    { key: 'Founded', value: '1 Blossom 1', when: { year: 1, month: 1, day: 1 } },
    { key: 'Still lived in', value: 'Yes' },
    { key: 'Hearths', value: '900' },
  ])
  // A pick that isn't offered and a link to no page are worth a look, and stay as they were written.
  const skep = read.content.pages.find((p) => p.key === 'skep')!
  expect(skep.fields).toEqual([
    { key: 'Kind', value: 'Hamlet' },
    { key: 'Realm', value: 'The Nobody' },
    { key: 'Founded', value: 'about the year 40' },
  ])
  const warnings = read.problems.filter((p) => p.level !== 'error').map((p) => p.message).join('\n')
  expect(warnings).toContain('Hamlet')
  expect(warnings).toContain('The Nobody')
})

test('sessions in a world with no campaign are a mistake the checker names', () => {
  const read = parseExampleFiles({ 'world.md': WORLD, 'sessions/session-1.md': '---\nnumber: 1\ntitle: One\n---\n\nA plan.\n' }, [])
  expect(read.problems.filter((p) => p.level === 'error').map((p) => p.message).join('\n')).toContain('no campaign')
})

test('stories, chapters, beasts, families and a quest’s steps are read from their files, and the checker names what is missing', () => {
  const files = {
    'world.md': WORLD.replace('sheets:\n', 'campaign:\n  name: One\n  description: Words.\nsheets:\n'),
    'a/tale.md': page_('type: story\nname: A Tale\nplayers: true'),
    'a/tale-1.md': page_('type: chapter\nname: One\nparent: tale\norder: 1\nsession: 1'),
    'a/eel.md': page_('type: beast\nname: The Eel'),
    'a/kin.md': page_('type: family\nname: The Kin'),
    'a/job.md': page_('type: quest\nname: A Job\nsteps:\n  - Go.\ngmSteps:\n  - Find out why.\nrewards:\n  - 20 silver\ngmRewards:\n  - Trouble'),
    'sessions/session-1.md': '---\nnumber: 1\ntitle: One\n---\n\nA plan.\n',
  }
  const read = parseExampleFiles(files, [])
  expect(read.problems).toEqual([])
  const page = (key: string) => read.content.pages.find((p) => p.key === key)!
  expect(['tale', 'tale-1', 'eel', 'kin', 'job'].map((k) => [page(k).type, page(k).kind])).toEqual([['custom', 'story'], ['custom', 'chapter'], ['custom', 'beast'], ['custom', 'family'], ['quest', undefined]])
  expect([page('tale-1').parent, page('tale-1').order, page('tale-1').session, !!page('tale-1').players]).toEqual(['tale', 1, 1, false])
  expect(page('job')).toMatchObject({ steps: ['Go.'], gmSteps: ['Find out why.'], rewards: ['20 silver'], gmRewards: ['Trouble'] })
  // A chapter in no story, in a page that isn't one, or of a session there isn't; steps on something that isn't a quest.
  const bad = parseExampleFiles({ ...files, 'a/lost.md': page_('type: chapter\nname: Lost\norder: 1'), 'a/tale-1.md': page_('type: chapter\nname: One\nparent: job\norder: 1\nsession: 4'), 'a/eel.md': page_('type: beast\nname: The Eel\nsteps:\n  - Swim.') }, [])
  const said = bad.problems.map((p) => p.message).join('\n')
  for (const words of ['A chapter needs a "parent"', 'isn\'t a story', 'only shows on a quest']) expect(said).toContain(words)
  expect(said).toContain('4')
})

async function freshContext(browser: Browser) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

/** The Meridew copy on this device: its id and its maps, straight from the database. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ id: string; exampleOf?: string; maps: { id: string; name: string }[]; campaigns: number; examples: number }>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['worlds', 'maps', 'campaigns'], 'readonly')
          const worlds = tx.objectStore('worlds').getAll()
          const maps = tx.objectStore('maps').getAll()
          const campaigns = tx.objectStore('campaigns').getAll()
          tx.oncomplete = () => {
            idb.close()
            const w = worlds.result.find((x: { name: string }) => x.name === 'Meridew')
            resolve({
              id: w.id,
              exampleOf: w.exampleOf,
              maps: maps.result.filter((m: { worldId: string }) => m.worldId === w.id).map((m: { id: string; name: string }) => ({ id: m.id, name: m.name })),
              campaigns: campaigns.result.filter((c: { worldId: string }) => c.worldId === w.id).length,
              examples: worlds.result.filter((x: { example?: number }) => x.example).length,
            })
          }
        }
      }),
  )

test('every [[link]] in the examples and the starter worlds lands on a page, and none is to a story (links don’t reach stories)', () => {
  const root = join(import.meta.dirname, '../worlds')
  for (const world of readdirSync(root)) {
    const files = Object.fromEntries(readdirSync(join(root, world), { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.md')).map((f) => [f, readFileSync(join(root, world, f), 'utf8')]))
    const { content } = parseExampleFiles(files, [])
    const names = new Set(content.pages.filter((p) => p.kind !== 'story' && p.kind !== 'chapter').flatMap((p) => [p.name, ...(p.aliases ?? [])]).map((n) => n.trim().toLowerCase()))
    const dead = Object.entries(files).filter(([f]) => f !== 'README.md').flatMap(([f, text]) => [...text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].filter((m) => !names.has(m[1].trim().toLowerCase())).map((m) => `${world}/${f}: ${m[0]}`))
    expect(dead).toEqual([])
  }
})

test('Meridew opens from the shelf as a worldbuilding world, and shows each worldbuilding tool at work', async ({ browser }) => {
  test.setTimeout(300_000)
  const context = await freshContext(browser)
  try {
    const page = await context.newPage()
    await page.goto('/')
    // On an empty shelf the welcome names it for someone building a world, and it is the third book.
    await expect(page.locator('.welcome-sample')).toContainText('Meridew, a small setting with no game in it')
    const book = page.locator('.shelf.examples .book-example', { hasText: 'Meridew' })
    await expect(book).toContainText('no game')
    await book.click()
    await page.waitForURL(/\/w\/meridew\/p\/start-here/, { timeout: 120_000 })
    await expect(page.getByRole('heading', { name: 'Start Here', level: 1 })).toBeVisible()
    // Both maps are drawn after the pages arrive.
    await page.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('example.toDraw.')), undefined, { timeout: 240_000, polling: 500 })
    const meridew = await stored(page)
    expect(meridew.exampleOf).toBe('meridew')
    expect(meridew.campaigns).toBe(0)
    expect(meridew.maps.map((m) => m.name).sort()).toEqual(['Combe', 'The Vale of Meridew'])
    const w = '/w/meridew'

    // A worldbuilding world: no Session or Campaign area, History, and the page says Public, not Players.
    const areas = page.locator('.areas')
    await expect(areas.getByRole('link', { name: /Session/ })).toHaveCount(0)
    await expect(areas.getByRole('link', { name: /Story/ })).toHaveCount(0)
    await expect(areas.getByRole('link', { name: 'History', exact: true })).toBeVisible()
    await expect(areas.getByRole('link', { name: 'Campaign', exact: true })).toHaveCount(0)
    await expect(page.locator('.vis-control')).toContainText('Public')
    await open(page, `${w}/p/the-beeless-hill`)
    await expect(page.locator('.vis-control')).toContainText('Public')
    await expect(page.locator('.vis-control')).not.toContainText('Players')
    const secret = page.locator('main .secret').first()
    await expect(secret).toContainText('The mound is a grave')
    await expect.poll(() => secret.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('Private')
    await open(page, `${w}/p/what-really-happened-to-the-bees`)
    await expect(page.locator('.vis-control')).toContainText('Private')
    await expect(page.locator('.vis-control')).not.toContainText('GM only')

    // Details from the sheet: a heading, a pick-list chip, a link and a date; and the table's columns.
    await open(page, `${w}/p/combe`)
    await expect(page.locator('main')).toContainText('At a glance')
    await expect(page.locator('main').getByRole('link', { name: 'The Moot of Free Towns' }).first()).toBeVisible()
    await open(page, `${w}/locations?view=table`)
    const table = page.locator('main table')
    await expect(table.locator('thead')).toContainText('Realm')
    await expect(table.locator('thead')).toContainText('Founded')
    const combe = table.locator('tbody tr', { has: page.getByRole('link', { name: 'Combe', exact: true }) })
    await expect(combe.getByRole('link', { name: 'The Moot of Free Towns' })).toBeVisible()
    await expect(combe).toContainText('1 Blossom 1 AH')

    // The timeline: ages as bands, and the events that lasted as bars.
    await open(page, `${w}/timeline`)
    await expect(page.locator('.tl-band')).toHaveCount(4)
    await expect.poll(() => page.locator('.tl-ev.tl-span').count()).toBeGreaterThanOrEqual(5)
    await expect(page.locator('main')).not.toContainText('campaign')

    // The vale's map: layers (Secrets starts switched off), the time bar, and a different ruler in 100 AH.
    const vale = meridew.maps.find((m) => m.name === 'The Vale of Meridew')!
    await open(page, `${w}/maps/${vale.id}`)
    const layers = page.getByRole('navigation', { name: 'Layers' })
    await expect(layers.getByRole('button', { name: /Realms/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(layers.getByRole('button', { name: /Secrets/ })).toHaveAttribute('aria-pressed', 'false')
    const bar = page.getByRole('group', { name: 'The map through time' })
    await expect(bar.locator('.time-date')).toHaveText('Today, 12 Clover 412 AH')
    const realms = page.locator('.leaflet-tooltip.realm-name')
    await expect(realms.filter({ hasText: 'The Free Towns' })).toHaveCount(1)
    await expect(realms.filter({ hasText: 'The Hive-Crown' })).toHaveCount(0)
    await open(page, `${w}/maps/${vale.id}?at=100.1.1`)
    await expect(realms.filter({ hasText: 'The Hive-Crown' })).toHaveCount(1)
    await expect(realms.filter({ hasText: 'The Free Towns' })).toHaveCount(0)
    await expect(realms.filter({ hasText: 'The Cairnfolk' })).toHaveCount(1)

    // The digest's additions (4.3a): a story in two chapters, a family whose tree is found from its people's own pages, a beast and a table.
    await open(page, `${w}/stories`)
    await expect(page.locator('main')).toContainText('The Girl Who Pinched It Out')
    await expect(page.locator('main')).toContainText('2 chapters')
    await open(page, `${w}/web?view=family`)
    for (const name of ['Ambrose Millward', 'Edda Millward', 'Corra Millward']) await expect(page.locator('main')).toContainText(name)
    await open(page, `${w}/p/the-millwards-of-the-toll-keep`)
    await expect(page.locator('.entity-head .kicker')).toContainText('Family')
    await expect(page.locator('main').getByRole('link', { name: 'The Toll Keep' }).first()).toBeVisible()
    await expect(page.locator('main')).toContainText('He never sent it')
    await open(page, `${w}/p/the-weir-eel`)
    await expect(page.locator('.entity-head .kicker')).toContainText('Beast')
    await expect(page.locator('main')).toContainText('There was never an eel')
    await open(page, `${w}/p/what-is-in-the-pot`)
    await expect(page.getByRole('button', { name: 'Roll on What Is in the Pot?' })).toBeVisible()

    // Vael Ardith is still the main example, opens beside it, and stays a campaign world.
    await page.goto('/')
    await expect(page.locator('.shelf.examples').getByRole('button', { name: /Meridew/ })).toHaveCount(1)
    await expect(page.locator('.shelf.examples .book-example', { hasText: 'Vael Ardith' })).toHaveCount(1)

    // As a reader: nothing Private. The page, the passage, the layer and the secret pin are gone.
    await page.evaluate((id) => {
      localStorage.setItem(`viewMode.${id}`, 'player')
      localStorage.setItem(`previewAs.${id}`, '')
    }, meridew.id)
    await open(page, `${w}/p/the-beeless-hill`)
    await expect(page.getByRole('heading', { name: 'The Beeless Hill', level: 1 })).toBeVisible()
    await expect(page.locator('main')).not.toContainText('The mound is a grave')
    await expect(page.locator('main')).not.toContainText('Aunt Reed')
    await open(page, `${w}/p/what-really-happened-to-the-bees`)
    await expect(page.locator('main')).not.toContainText('Maelis tells her council')
    await expect(page.getByRole('heading', { name: 'What Really Happened to the Bees', level: 1 })).toHaveCount(0)
    await open(page, `${w}/p/the-weir-eel`)
    await expect(page.locator('main')).toContainText('Nobody has. The League offered')
    await expect(page.locator('main')).not.toContainText('There was never an eel')
    await expect(page.locator('main')).not.toContainText('fenwives')
    await open(page, `${w}/p/the-millwards-of-the-toll-keep`)
    await expect(page.locator('main')).toContainText('By having barley when nobody else did')
    await expect(page.locator('main')).not.toContainText('He never sent it')
    await open(page, `${w}/stories`)
    await expect(page.locator('main')).toContainText('The Girl Who Pinched It Out')
    await open(page, `${w}/maps/${vale.id}`)
    await expect(page.getByRole('group', { name: 'The map through time' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Layers' }).getByRole('button', { name: /Realms/ })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Layers' }).getByRole('button', { name: /Secrets/ })).toHaveCount(0)
    await expect(page.locator('.leaflet-container')).not.toContainText('Maelis')
    await expect(page.locator('.leaflet-container')).not.toContainText('Aunt Reed')

    // The Timeline opens for a reader by its address and on a reload, and a place where nothing public happened says so (HISTORY-1: it crashed, all three).
    const crash = page.getByText('Something went wrong with this page')
    await open(page, `${w}/timeline`)
    await expect(page.locator('.tl-ev').first()).toBeVisible()
    await page.reload()
    await expect(page.locator('.tl-ev').first()).toBeVisible()
    await page.getByLabel('Where').selectOption({ label: 'Amberhand Bridge' })
    await expect(page.getByText('No events here yet.')).toBeVisible()
    await page.locator('.timeline-controls').getByRole('button', { name: 'List' }).click()
    await expect(page.getByText('No events here yet.')).toBeVisible()
    await expect(crash).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, `${w}/timeline?view=line`)
    await expect(page.locator('.tl-ev').first()).toBeVisible()
    await expect(crash).toHaveCount(0)

    // As it ships, the List is in the order of the years: The Toll Years (262) before The Barley Rising (331) (HISTORY-3).
    await open(page, `${w}/timeline?view=list`)
    await expect(page.locator('ol.timeline').getByRole('link', { name: 'The Toll Years' }).first()).toBeVisible()
    const order = await page.locator('ol.timeline .what > a').allTextContents()
    expect(order.indexOf('The Toll Years')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('The Toll Years')).toBeLessThan(order.indexOf('The Barley Rising'))
  } finally {
    await context.close()
  }
})
