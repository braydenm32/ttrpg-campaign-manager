import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, open, setView, test } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { Entity, World } from '../src/db'
import { BEAST, BEAST_SHEET, beastKind, beastPage, beastTemplate } from '../src/beasts'
import { BESTIARY_SITE, REFERENCE_SOURCES, SOURCES, SYSTEM_SOURCES } from '../src/lookup/sources'
import type { BundledEntry } from '../src/lookup/fetch'
import { BEAST_TABLES, STARTER_TABLES } from '../src/starterTables'

/**
 * Beast lore (the beasts that come with the app, in Look it up's Worldbuilding references) and the
 * Beast kind of page, on a laptop.
 *
 * Without a browser: the file the app reads is in step with the Markdown it is written in; every
 * beast has its kind, its details, the bestiary's headings and a page of its own at The Medieval
 * Bestiary; Beast lore belongs to no game (so the fight list never takes it for a book of monsters);
 * the kind's sheet, template and tables are as the help tip says.
 *
 * In the example world: a beast is found by another of its names and by an idea, read with its
 * “Read more” link, and kept as a Beast, which adds the kind with its sheet, template and tables;
 * reading through a kind lists all of it; the one button adds the kind and its Undo takes it all
 * away; players read the lore and keep nothing. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const rules = JSON.parse(readFileSync('public/rules/bestiary.json', 'utf8')) as { name: string; credit: string; more: string; entries: BundledEntry[] }

test('the beasts file is in step with the Markdown, and every beast is whole', () => {
  execFileSync('node', ['scripts/build-bestiary.mjs', '--check'])
  expect(rules.entries.length).toBeGreaterThanOrEqual(120)
  const kinds = BEAST_SHEET.find((x) => x.name === 'Kind')!.options!
  const names = new Set<string>()
  const pages = new Set<string>()
  for (const e of rules.entries) {
    expect(names.has(e.t), e.t).toBe(false)
    names.add(e.t)
    expect(kinds, e.t).toContain(e.k)
    expect(e.y, e.t).toBe('lore')
    // Its own page at The Medieval Bestiary, and nobody else's.
    expect(e.u, e.t).toMatch(new RegExp(`^${BESTIARY_SITE}/beasts/beast\\d+\\.htm$`))
    expect(pages.has(e.u!), e.t).toBe(false)
    pages.add(e.u!)
    for (const h of ['### Looks and habits', '### What it meant', '**In a world of your own:**', '### Who says so']) expect(e.b, `${e.t}: ${h}`).toContain(h)
    // The details are the sheet's, by name.
    const keys = e.f.map((f) => f.key)
    expect(keys.slice(0, 3), e.t).toEqual(['Kind', 'Found in', 'Stands for'])
    for (const k of keys) expect(BEAST_SHEET.map((x) => x.name), `${e.t}: ${k}`).toContain(k)
    expect(e.f[0].value, e.t).toBe(e.k)
    // Its opening line is one sentence, so it is the summary whole (firstLine in src/lookup/fetch.ts).
    const line = e.b.split('\n\n')[0]
    expect(line.match(/^.{20,200}?[.!?](\s|$)/)?.[0].trim(), e.t).toBe(line)
    // Nothing is a link into the app or a secret passage.
    expect(e.b, e.t).not.toMatch(/\[\[|:::/)
  }
  expect(rules.more).toContain('{name}')
  expect(rules.more).toContain('{url}')
})

test('Beast lore belongs to no game, and the kind’s sheet, template and tables are what the tip promises', () => {
  expect(REFERENCE_SOURCES).toContain('beasts')
  expect(Object.values(SYSTEM_SOURCES).flat()).not.toContain('beasts')
  expect(SOURCES.beasts.kind).toBe('bundled')
  expect(SOURCES.beasts.blurb).toContain(String(rules.entries.length))

  expect(BEAST_SHEET.map((x) => x.name)).toEqual(['Kind', 'Found in', 'Stands for', 'Weakness', 'Good for'])
  const t = beastTemplate('w', 'k')
  expect(t).toMatchObject({ type: 'custom', customType: 'k', template: true, visibility: 'gm' })
  expect(t.body).toContain('### What people here believe')
  // The truth of a beast is the GM's: it is in the private notes, never in the page's text.
  expect(t.body).not.toContain('truth')
  expect(t.gmNotes).toContain('### The truth of it')
  expect(t.fields.map((f) => f.key)).toEqual(BEAST_SHEET.map((x) => x.name))

  expect(BEAST_TABLES.map((x) => x.name)).toEqual(['Beast: a strange habit', 'Beast: what it stands for', 'Beast: what its parts are good for', 'Beast: its one weakness'])
  for (const table of BEAST_TABLES) expect(table.entries.length, table.name).toBe(20)
  expect(STARTER_TABLES.map((x) => x.name).filter((n) => n.startsWith('Beast'))).toEqual([])

  expect(beastKind({ customTypes: [{ id: 'a', one: 'Ship', many: 'Ships', icon: '⛵' }] })).toBeUndefined()
  expect(beastKind({ customTypes: [{ id: 'b', one: ' beast ', many: 'Creatures', icon: '🐾' }] })?.id).toBe('b')
  // The opening line is the page's summary, so the page's text starts after it.
  const kept = beastPage({ summary: 'A line.', body: 'A line.\n\n### Looks and habits\n\nLore.', credit: '*Credit.*' })
  expect(kept.body).toBe('### Looks and habits\n\nLore.\n\n---\n\n*Credit.*')
  expect(beastPage({ summary: 'Another.', body: 'Lore.', credit: '*Credit.*' }).body).toBe('Lore.\n\n---\n\n*Credit.*')
  // No heading with nothing under it (WORLDBUILDING-20): those are the template's, for a beast written from nothing.
  expect(kept).not.toHaveProperty('gmNotes')
})

const allPages = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      new Promise<Entity[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('entities', 'readonly').objectStore('entities').getAll()
          all.onsuccess = () => (req.result.close(), resolve(all.result as Entity[]))
        }
      }),
  )

test('a beast is found by another name, read, and kept as a Beast, which adds the kind to the world', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/lookup?in=refs`)
  const worldBefore = (await getRecord(page, 'worlds', world.id)) as Row
  const before = new Set((await allPages(page)).map((e) => e.id))
  try {
    const where = page.getByRole('group', { name: 'Where to look' })
    await expect(where.getByRole('button')).toHaveText(['Wikipedia', 'Beast lore', 'Real objects', 'Fashion History Timeline'])
    await where.getByRole('button', { name: 'Beast lore' }).click()
    const box = page.getByRole('searchbox', { name: 'Look up' })

    // By an idea: the words anywhere in the lore.
    await box.fill('envy')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await expect(page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Lynx', exact: true })).toBeVisible()

    // By another of its names.
    await box.fill('cockatrice')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    const hits = page.getByRole('list', { name: 'Results' })
    await expect(hits.getByRole('listitem').first()).toContainText('Basilisk')
    await hits.getByRole('button', { name: 'Basilisk', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result.getByRole('heading', { name: 'Basilisk' })).toBeVisible()
    await expect(result).toContainText('In a world of your own:')
    await expect(result.locator('.sheet-fields')).toContainText('Serpent')
    const more = result.getByRole('link', { name: /Read more at The Medieval Bestiary/ })
    await expect(more).toHaveAttribute('href', 'https://medievalbestiary.info/beasts/beast265.htm')
    await expect(more).toHaveAttribute('target', '_blank')
    await expect(result.getByRole('link', { name: 'Basilisk at The Medieval Bestiary' })).toHaveAttribute('href', 'https://medievalbestiary.info/beasts/beast265.htm')

    // Kept as a Beast: the world has no such kind yet, so it comes with the page.
    await expect(result.getByRole('combobox', { name: 'Kind' })).toHaveValue('beast:new')
    await result.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Basilisk', level: 1 })).toBeVisible()
    await expect(page.locator('.undo-toast')).toContainText('added Beasts as a kind of page')

    const now = (await getRecord(page, 'worlds', world.id)) as unknown as World
    const kind = beastKind(now)!
    expect(kind).toMatchObject(BEAST)
    expect(now.gmScreen?.sheets?.[`custom:${kind.id}`]?.map((x) => x.name)).toEqual(BEAST_SHEET.map((x) => x.name))
    const made = (await allPages(page)).filter((e) => !before.has(e.id))
    const kept = made.find((e) => e.name === 'Basilisk')!
    expect(kept).toMatchObject({ type: 'custom', customType: kind.id, visibility: 'gm' })
    expect(kept.fields.find((f) => f.key === 'Kind')?.value).toBe('Serpent')
    expect(kept.fields.find((f) => f.key === 'Weakness')?.value).toContain('weasel')
    expect(kept.body).not.toMatch(/^#+ .*\n+(?=#|---|(?![^]))/m)
    // Its opening line is the summary, said once.
    expect(kept.summary).toBe('The little king of serpents, half a foot long, whose look, breath and hiss all kill.')
    expect(kept.body.startsWith('Also called cockatrice, regulus.')).toBe(true)
    expect(kept.body).toContain('[Basilisk at The Medieval Bestiary](https://medievalbestiary.info/beasts/beast265.htm), by David Badke.')
    expect(kept.gmNotes ?? '').toBe('')
    expect(made.filter((e) => e.template).map((e) => e.name)).toEqual(['Beast'])
    expect(made.filter((e) => e.type === 'table').map((e) => e.name).sort()).toEqual(BEAST_TABLES.map((x) => x.name).sort())

    // The next beast is kept as the kind the world now has, and the screen links to the world's beasts.
    await open(page, `/w/${world.slug}/lookup?in=refs`)
    await where.getByRole('button', { name: 'Beast lore' }).click()
    await expect(page.locator('.lookup-browse').getByRole('link', { name: /Your world’s beasts/ })).toBeVisible()
    await page.locator('.lookup-browse').getByRole('button', { name: /^Birds/ }).click()
    const birds = rules.entries.filter((e) => e.k === 'Bird')
    await expect(page.getByRole('list', { name: 'Results' }).getByRole('listitem')).toHaveCount(birds.length)
    await page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Pelican', exact: true }).click()
    await expect(page.locator('.lookup-result').getByRole('combobox', { name: 'Kind' })).toHaveValue(`custom:${kind.id}`)
  } finally {
    const made = (await allPages(page)).filter((e) => !before.has(e.id))
    await putBack(page, 'entities', made.map((e) => [e.id, null]))
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('the one button adds the Beast kind, and its Undo takes all of it away again', async ({ page, world }) => {
  // The Toolbox's address opens the references on Beast lore.
  await open(page, `/w/${world.slug}/lookup?in=refs&from=beasts`)
  const worldBefore = (await getRecord(page, 'worlds', world.id)) as Row
  const before = new Set((await allPages(page)).map((e) => e.id))
  try {
    await expect(page.getByRole('group', { name: 'Where to look' }).getByRole('button', { name: 'Beast lore' })).toHaveClass(/on/)
    await page.locator('.lookup-browse').getByRole('button', { name: /Add Beasts as a kind of page/ }).click()
    const note = page.locator('.undo-toast')
    await expect(note).toContainText('Added Beasts')
    await expect.poll(async () => !!beastKind((await getRecord(page, 'worlds', world.id)) as unknown as World)).toBe(true)
    const kind = beastKind((await getRecord(page, 'worlds', world.id)) as unknown as World)!
    await expect.poll(async () => (await allPages(page)).filter((e) => !before.has(e.id)).length).toBe(5)
    await expect(page.locator('.lookup-browse').getByRole('link', { name: /Your world’s beasts/ })).toBeVisible()

    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await allPages(page)).filter((e) => !before.has(e.id)).length).toBe(0)
    await expect.poll(async () => beastKind((await getRecord(page, 'worlds', world.id)) as unknown as World)).toBeUndefined()
    const after = (await getRecord(page, 'worlds', world.id)) as unknown as World
    expect(after.gmScreen?.sheets?.[`custom:${kind.id}`]).toBeUndefined()
    await expect(page.locator('.lookup-browse').getByRole('button', { name: /Add Beasts as a kind of page/ })).toBeVisible()
    // Picking the other place to look lets go of the address's choice.
    await page.getByRole('group', { name: 'Where to look' }).getByRole('button', { name: 'Wikipedia' }).click()
    await expect(page).not.toHaveURL(/from=beasts/)
    await expect(page).toHaveURL(/in=refs/)
  } finally {
    const made = (await allPages(page)).filter((e) => !before.has(e.id))
    await putBack(page, 'entities', made.map((e) => [e.id, null]))
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('players read the beast lore and keep nothing', async ({ page, world }) => {
  const player = await page.context().newPage()
  try {
    await setView(player, world, 'player')
    await open(player, `/w/${world.slug}/lookup?in=refs`)
    await player.getByRole('group', { name: 'Where to look' }).getByRole('button', { name: 'Beast lore' }).click()
    await expect(player.locator('.lookup-browse').getByRole('button', { name: /Add Beasts/ })).toHaveCount(0)
    await player.getByRole('searchbox', { name: 'Look up' }).fill('pelican')
    await player.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await player.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Pelican', exact: true }).click()
    await expect(player.locator('.lookup-result')).toContainText('brings them back to life with its own blood')
    await expect(player.locator('.lookup-result').getByRole('link', { name: /Read more at The Medieval Bestiary/ })).toBeVisible()
    await expect(player.getByRole('button', { name: 'Make the page' })).toHaveCount(0)
  } finally {
    await player.close()
  }
})
