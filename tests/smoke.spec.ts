import { readFile } from 'node:fs/promises'
import { expect, open, setView, settle, test } from './fixtures'
import { FILE, ids, MAP, putMap, takeAway, widths } from './lib/bigPicture'
import { expectPicture, hear, keepingAgain } from './lib/pictures'
import { getRecord, patchRecord } from './lib/records'

/**
 * A small set for the browsers the other tests don't use (CODE-11): Safari's engine (WebKit) and
 * Firefox's, on GitHub (the "other-browsers" job in .github/workflows/tests.yml), and Chromium with the
 * rest. The things that differ between browsers: keeping a world on the device, typing in the formatted
 * editor, drawing a map, saving and reading a file, and keeping a secret from players. Keep it small:
 * how each screen works is tested in Chromium.
 */

test('the main screens open without an error', async ({ page, pageErrors, world }) => {
  test.setTimeout(180_000)
  await open(page, '/')
  await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
  const w = `/w/${world.slug}`
  for (const path of ['', '/npcs', `/p/${world.pageSlug('Ford Street')}`, '/maps', '/timeline', '/web', '/quests', '/generators', '/settings', '/toolbox']) {
    await open(page, `${w}${path}`)
    await expect(page.locator('main').locator('h1, h2, h3').filter({ visible: true }).first(), path).toBeVisible()
    await expect(page.getByText('Something went wrong'), path).toHaveCount(0)
  }
  expect(pageErrors).toEqual([])
})

test('words typed in the formatted editor are saved, and are still there after closing the tab', async ({ page, world, atlas }) => {
  const place = world.page('Ford Street')
  const address = `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`
  await open(page, `${address}?edit=1`)
  const was = String((await getRecord(page, 'entities', place.id))!.body)
  try {
    const text = page.locator('.text-field').first().locator('.pm-text')
    await text.locator(':scope > *').last().click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Smoke test words')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', place.id))?.body)).toContain('Smoke test words')
    const again = await atlas.context.newPage()
    await open(again, address)
    await expect(again.getByRole('main').getByText('Smoke test words').first()).toBeVisible()
    await again.close()
  } finally {
    await patchRecord(page, 'entities', place.id, { body: was })
  }
})

test('a map shows its picture and its pins', async ({ page, world, pageErrors }) => {
  const map = world.dump.maps.find((m) => world.dump.pins.some((p) => p.mapId === m.id))!
  const heard = hear(page)
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  await expect(page.locator('.leaflet-container')).toBeVisible()
  await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible()
  // The picture itself, not only its frame.
  await expectPicture(page, page.locator('.leaflet-image-layer').first(), heard, map.imageId)
  expect(pageErrors).toEqual([])
})

test('a map with a very large picture shows it, whether or not this browser can keep a small copy', async ({ page, world, pageErrors, browserName }) => {
  test.setTimeout(90_000)
  await open(page, `/w/${world.slug}`)
  await putMap(page, world.id)
  try {
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(async () => (await widths(page)).at(-1) ?? 0).toBeGreaterThan(0)
    // Said in the run's output, since not every browser need make one (docs/notes/maps.md, “Very large pictures”).
    const made = await expect.poll(() => ids(page), { timeout: 25_000 }).toEqual([FILE]).then(() => true, () => false)
    console.log(`${browserName}: ${made ? 'keeps' : 'keeps no'} small copy of a very large map picture`)
    // (one of the two; both only for the moment the copy takes over)
    await expect.poll(async () => (await widths(page)).join(), { timeout: 20_000 }).toMatch(made ? /^4096$/ : /^(4096|6000)$/)
    await page.reload()
    await expect.poll(async () => (await widths(page)).join(), { timeout: 20_000 }).toMatch(made ? /^4096$/ : /^(4096|6000)$/)
    expect(pageErrors).toEqual([])
  } finally {
    await takeAway(page)
  }
})

test('a page shows its picture, also after the picture’s file was changed and saved again', async ({ page, world, atlas, browserName }) => {
  // Safari has lost pictures that were read from the device and saved again (WebKit bug 235687), and that is what
  // renaming a file, tagging it or showing it to players does: the whole row is written once more, picture and all.
  const person = world.dump.entities.find((e) => e.type === 'npc' && e.imageId && !e.template)!
  const file = person.imageId!
  const said = hear(page)
  await open(page, `/w/${world.slug}/assets`)
  const again = await keepingAgain(page).catch((e: Error) => [`(couldn’t be tried: ${e.message})`])
  console.log([`A picture read from the device and saved again, in ${browserName}:`, ...again].join('\n  '))
  const name = String((await getRecord(page, 'assets', file))!.name)
  const seen = async () => {
    const tab = await atlas.context.newPage()
    const heard = hear(tab)
    await open(tab, `/w/${world.slug}/p/${world.pageSlug(person.name)}`)
    await expectPicture(tab, tab.locator('img.portrait').first(), heard, file)
    await tab.close()
  }
  await seen()
  await page.getByLabel('Filter files').fill(name)
  await page.locator('.asset-tile-open').first().click()
  const box = page.getByRole('dialog').getByLabel('File name')
  await expect(box).toHaveValue(name)
  const renamed = async (to: string) => {
    await box.fill(to)
    try {
      await expect.poll(async () => (await getRecord(page, 'assets', file))?.name).toBe(to)
    } catch (e) {
      // The box still holding the new name with the record on the old one: the typing arrived and the save didn't.
      // The box back on the old name: the save was refused (the app's note says so), or the typing never counted.
      const row = await getRecord(page, 'assets', file).catch(() => undefined)
      const notes = await page.locator('.save-warning').allInnerTexts()
      throw new Error([(e as Error).message, '', `The name box reads: ${await box.inputValue().catch(() => '(gone)')}`, `The record: name ${row?.name}, updatedAt ${row?.updatedAt}, ${row?.size} bytes`, `The app’s notes: ${notes.join(' | ') || 'none'}`, ...(said.length ? said : ['nothing in the console'])].join('\n  '), { cause: e })
    }
  }
  // Both are told: a picture lost by the first save must not be hidden by the second one failing after it.
  const wrong: unknown[] = []
  try {
    await renamed('Saved again.webp')
    await seen()
  } catch (e) {
    wrong.push(e)
  }
  // On the screen, not with patchRecord: a picture doesn't survive the trip out of the page and back.
  await renamed(name).catch((e: unknown) => wrong.push(e))
  if (wrong.length) throw wrong.length > 1 ? new Error(wrong.map((e, i) => `${i + 1}. ${(e as Error).message}`).join('\n\n'), { cause: wrong[0] }) : wrong[0]
})

test('search opens from the keyboard and goes to a page', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Search' })
  await search.locator('input').first().fill('Ford Street')
  await search.locator('.search-results button').filter({ has: page.locator('strong', { hasText: /^\s*Ford Street\s*$/ }) }).first().click()
  await page.waitForURL(new RegExp(`/p/${world.pageSlug('Ford Street')}`))
  await settle(page)
  await expect(page.getByRole('main').getByText('Ford Street').first()).toBeVisible()
})

test('a player gets a page without what only the GM may read', async ({ page, world }) => {
  const place = world.dump.entities.find((e) => e.visibility === 'players' && /:::gm\s*\n([^\n]{40,})/.test(String(e.body)) && !(e as { template?: boolean }).template)!
  const secret = /:::gm\s*\n([^\n]{40,})/.exec(String(place.body))![1].replace(/[[\]*_|]/g, ' ').trim().split(/\s+/).slice(0, 4).join(' ')
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}/p/${world.pageSlug(place.name)}`)
  await expect(page.getByRole('main').getByText(place.name).first()).toBeVisible()
  expect((await page.locator('body').textContent())!.replace(/\s+/g, ' ')).not.toContain(secret)
})

test('a backup downloads as a whole file, and one can be read back in', async ({ page, world }) => {
  test.setTimeout(180_000)
  await open(page, `/w/${world.slug}/settings?tab=data`)
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
  // A zip, with the example's pictures in it.
  const file = await readFile(await download.path())
  expect(file.subarray(0, 2).toString()).toBe('PK')
  expect(file.length).toBeGreaterThan(100_000)
  await open(page, '/')
  await page.locator('input[type=file]').first().setInputFiles(await download.path())
  // The world is still here, so it asks: read to the end, and understood.
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Keep both' })).toBeVisible()
})
