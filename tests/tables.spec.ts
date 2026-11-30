import { unzipSync, strFromU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
import { expect, open, test, type Page } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * Random tables (src/tables.tsx, src/tableRoller.tsx), on a laptop:
 *  - a table rolled with a die numbers its lines ("1-3: Rats" covers 1 to 3); every roll says the
 *    number it came to, and one part of it (dice, another table) can be rolled again on its own;
 *  - a table that uses each line once never gives a line twice until the GM starts it over (with
 *    Undo); the used lines are kept with the GM screen, never sent to players;
 *  - "Download your tables" gives a .zip of Markdown files with the table's settings in them;
 *  - a player rolls on a table their GM marked "Players can roll this", and the roll goes to the table.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type WorldRow = Row & { gmScreen?: { usedLines?: Record<string, string[]> } }
const usedOf = async (page: Page, worldId: string, tableId: string) => ((await getRecord(page, 'worlds', worldId)) as WorldRow).gmScreen?.usedLines?.[tableId]

test('a table rolled with a die numbers its lines, says the number rolled, and rolls one part again', async ({ page, world }) => {
  const table = world.page('Sleeper Dreams')
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'entities', table.id))!
  try {
    // A d6 always lands on the first line; the second (7-8) is out of its reach.
    await patchRecord(page, 'entities', table.id, { tableDie: 'd6', entries: ['1-6: {1d4} rats and {Last Candle Rumours}', '7-8: A quiet night.'] })
    await open(page, `/w/${world.slug}/p/${table.id}`)
    const list = page.locator('.table-entries')
    await expect(list.locator('.table-line-number')).toHaveText(['1–6', '7–8'])
    await expect(page.locator('.table-settings')).toHaveText('Roll d6')

    const roller = page.locator('.table-roller')
    const result = roller.locator('.table-result').first()
    await roller.getByRole('button', { name: 'Roll on Sleeper Dreams' }).click()
    await expect(result).toContainText('rats and')
    const n = Number(await result.locator('.table-number').textContent())
    expect(n).toBeGreaterThanOrEqual(1)
    expect(n).toBeLessThanOrEqual(6)

    // Again: only the dice change; the rumour stays as it was, and there is still one roll on top.
    const rumourOf = async () => ((await result.locator('.markdown').first().textContent()) ?? '').replace(/^.*?rats and\s*/s, '')
    const rumour = await rumourOf()
    const again = result.getByRole('group', { name: 'Roll one part again' })
    await expect(again.getByRole('button', { name: 'Last Candle Rumours' })).toBeVisible()
    for (let i = 0; i < 5; i++) await again.getByRole('button', { name: '1d4', exact: true }).click()
    expect(await rumourOf()).toBe(rumour)
    await expect(roller.locator('.table-older')).toHaveCount(0)
    await expect(result.locator('.table-number')).toHaveText(String(n))
  } finally {
    await putBack(page, 'entities', [[table.id, before]])
  }
})

test('a table that uses each line once never repeats a line until the GM starts it over', async ({ page, world }) => {
  const table = world.page('Sleeper Dreams')
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'entities', table.id))!
  const worldBefore = await getRecord(page, 'worlds', world.id)
  try {
    await patchRecord(page, 'entities', table.id, { tableOnce: true, entries: ['Alpha', 'Beta', 'Gamma'] })
    await open(page, `/w/${world.slug}/p/${table.id}`)
    const roller = page.locator('.table-roller')
    const roll = roller.getByRole('button', { name: 'Roll on Sleeper Dreams' })
    for (let i = 1; i <= 3; i++) {
      await roll.click()
      await expect.poll(async () => (await usedOf(page, world.id, table.id))?.length).toBe(i)
    }
    expect([...((await usedOf(page, world.id, table.id)) ?? [])].sort()).toEqual(['Alpha', 'Beta', 'Gamma'])
    await expect(page.locator('.table-entries li.used')).toHaveCount(3)
    // Every line has been used: the fourth roll says so instead of repeating one.
    await roll.click()
    await expect(roller.locator('.table-result').first()).toContainText('every line has been used')
    // Kept with the GM screen, which never goes to players.
    expect((await getRecord(page, 'worlds', world.id))!.usedLines).toBeUndefined()

    await roller.getByRole('button', { name: 'Start over (3 used)' }).click()
    await expect.poll(() => usedOf(page, world.id, table.id)).toBeUndefined()
    await expect(page.locator('.table-entries li.used')).toHaveCount(0)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await usedOf(page, world.id, table.id))?.length).toBe(3)
  } finally {
    await putBack(page, 'entities', [[table.id, before]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('“Download your tables” gives Markdown files with each table’s settings', async ({ page, world }) => {
  const table = world.page('Sleeper Dreams')
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'entities', table.id))!
  try {
    await patchRecord(page, 'entities', table.id, { tableDie: '2d6', tableOnce: true, playersRoll: true })
    await open(page, `/w/${world.slug}/generators`)
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download your tables (.zip)' }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/\.zip$/)
    const files = unzipSync(await readFile((await file.path())!))
    const names = Object.keys(files)
    expect(names.some((n) => /Sleeper Dreams\.md$/.test(n))).toBe(true)
    // Only tables: no other kind of page in it.
    expect(names.filter((n) => n.endsWith('.md')).every((n) => /tables?\//i.test(n))).toBe(true)
    const text = strFromU8(files[names.find((n) => /Sleeper Dreams\.md$/.test(n))!])
    expect(text).toContain('roll with: "2d6"')
    expect(text).toContain('each line once: yes')
    expect(text).toContain('players can roll: yes')
    expect(text).toContain('You are in a warm room.')
  } finally {
    await putBack(page, 'entities', [[table.id, before]])
  }
})

test('a player rolls on a table their GM lets them roll, and the roll goes to the table', async ({ page, world }) => {
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const table = world.dump.entities.find((e) => e.type === 'table' && e.visibility === 'players')
  test.skip(!table, 'no table players can see in the example world')
  const id = `${table!.id}@mtestcop`
  try {
    await open(page, `/w/${copy.id}/p/${id}`)
    // Not marked: the player can roll for themselves, and nothing goes to the table.
    await page.getByRole('button', { name: `Roll on ${table!.name}` }).click()
    await expect(page.locator('.table-result').first()).toBeVisible()
    await expect(page.getByText('Everyone at the table sees this roll.')).toHaveCount(0)

    await patchRecord(page, 'entities', id, { playersRoll: true })
    await open(page, `/w/${copy.id}/p/${id}`)
    await page.getByRole('button', { name: `Roll on ${table!.name}` }).click()
    await expect(page.locator('.table-result').first()).toBeVisible()
    await expect.poll(() => rt.sent.filter((m) => m.event === 'dice').map((m) => m.payload.expr), { timeout: 20_000 }).toContain(table!.name.slice(0, 60))
    const sent = rt.sent.find((m) => m.event === 'dice')!.payload
    // Their character's first name, as with their dice.
    expect(String(sent.who)).not.toBe('')
    expect(String(sent.who)).not.toContain('GM')
    expect(Number(sent.total)).toBeGreaterThan(0)
  } finally {
    await copy.remove()
  }
})
