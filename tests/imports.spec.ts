import { readFileSync, writeFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { deflateRawSync } from 'node:zlib'
import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { planMarkdown } from '../src/importers'
import { stripSecrets } from '../src/Markdown'

/**
 * Files coming into the app, on a laptop: a ZIP made to freeze or fill the app (a world backup,
 * Import pages, a map pack) is refused at once with a plain message; a secret in an imported note
 * stays hidden from players once its page is revealed; pages without ids of their own all come in;
 * an import that runs out of room adds nothing and says so; the Files page says when the device is
 * full and carries on with the rest; a backup can't file map-pack pictures under a made-up account
 * or as another kind of file; and a character sheet's portrait is only fetched from the sites sheets
 * come from. An import can be looked at as one list (“See them”) and taken back, all but what was
 * changed since; and Obsidian's marks come in tidy without ever uncovering a secret (question 22). Each
 * test puts back what it changed.
 */

// ---------- ZIPs, written by hand so a test can make one say what it likes ----------

const u16 = (n: number) => Buffer.from([n & 0xff, (n >>> 8) & 0xff])
const u32 = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
const u64 = (n: number) => {
  const b = Buffer.alloc(8)
  b.writeBigUInt64LE(BigInt(n))
  return b
}
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff
  for (const x of buf) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** One file in a ZIP: its bytes, or (deflated) `packed` plus the `size` it claims to unpack to. */
interface Entry {
  name: string
  data?: Buffer
  packed?: Buffer
  size?: number
}

function zip(entries: Entry[]) {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const e of entries) {
    const name = Buffer.from(e.name)
    const method = e.packed ? 8 : 0
    const packed = e.packed ?? e.data ?? Buffer.alloc(0)
    const size = e.size ?? e.data?.length ?? packed.length
    const crc = crc32(e.data ?? Buffer.alloc(0))
    const head = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(method), u16(0), u16(0), u32(crc), u32(packed.length), u32(size), u16(name.length), u16(0), name])
    list.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(method), u16(0), u16(0), u32(crc), u32(packed.length), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(at), name]))
    parts.push(head, packed)
    at += head.length + packed.length
  }
  const cd = Buffer.concat(list)
  return Buffer.concat([...parts, cd, u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(at), u16(0)])
}

/** A ZIP64 file whose sizes are all 0xFFFFFFFF, with no ZIP64 field saying what they are: it froze the tab before. */
function zip64WithoutSizes(file: string) {
  const name = Buffer.from(file)
  const local = Buffer.concat([u32(0x04034b50), u16(45), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0xffffffff), u32(0xffffffff), u16(name.length), u16(0), name, Buffer.alloc(16)])
  const cd = Buffer.concat([u32(0x02014b50), u16(45), u16(45), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0xffffffff), u32(0xffffffff), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0), name])
  const z64At = local.length + cd.length
  const z64 = Buffer.concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(1), u64(1), u64(cd.length), u64(local.length)])
  const locator = Buffer.concat([u32(0x07064b50), u32(0), u64(z64At), u32(1)])
  const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff), u32(0xffffffff), u32(0xffffffff), u16(0)])
  return Buffer.concat([local, cd, z64, locator, end])
}

/** Says a few bytes, but unpacks to 64 MB (a zip bomb that lies about itself). */
const lyingBomb = (file: string): Entry => ({ name: file, packed: deflateRawSync(Buffer.alloc(64 * 1024 * 1024)), size: 1000 })
/** Says it unpacks to 2 GB. */
const hugeBomb = (file: string): Entry => ({ name: file, packed: deflateRawSync(Buffer.from('{}')), size: 0x7fffffff })

const TOO_BIG = 'This file is too big or damaged to open.'
/** A 1×1 PNG. */
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

// ---------- reading and tidying the database ----------

interface Stored {
  id: string
  worldId?: string
  name?: string
}

/** A table's rows, without pictures. */
function rows<T = Stored>(page: Page, table: string) {
  return page.evaluate(
    (table) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction(table, 'readonly').objectStore(table).getAll()
          all.onsuccess = () => {
            idb.close()
            resolve(all.result.map((r: Record<string, unknown>) => ({ ...r, blob: r.blob instanceof Blob ? { type: r.blob.type, size: r.blob.size } : undefined })) as T[])
          }
          all.onerror = () => reject(all.error)
        }
      }),
    table,
  )
}

/** Deletes rows for good, by id (or key). */
async function forget(page: Page, table: string, ids: string[]) {
  if (ids.length) await putBack(page, table, ids.map((id): [string, null] => [id, null]))
}

/** Makes the device "full" for files of these names: saving one fails the way a full browser does. */
function fillUpFor(page: Page, names: string[]) {
  return page.evaluate((names) => {
    for (const method of ['add', 'put'] as const) {
      const real = IDBObjectStore.prototype[method]
      IDBObjectStore.prototype[method] = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if (value && typeof value === 'object' && names.includes((value as { name?: string }).name ?? '')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
        return real.call(this, value, key)
      }
    }
  }, names)
}

const importArea = (page: Page) => page.locator('#settings-import')
/** The file box of one of Import pages' sources (Obsidian, Kanka, World Anvil). */
const source = (page: Page, label: string) => importArea(page).locator('.row', { hasText: label }).locator('input[type=file]').first()

// ---------- the tests ----------

test('a ZIP made to freeze or fill the app is refused at once, with a plain message', async ({ page, world }) => {
  const worlds = async () => (await rows(page, 'worlds')).length
  await open(page, '/')
  const before = await worlds()
  // A world backup: ZIP64 sizes left out, a file unpacking to more than it says, and one saying 2 GB.
  for (const backup of [zip64WithoutSizes('world.json'), zip([lyingBomb('world.json')]), zip([hugeBomb('world.json')])]) {
    const t0 = Date.now()
    await page.locator('input[type=file]').first().setInputFiles({ name: 'world.zip', mimeType: 'application/zip', buffer: backup })
    // Said on the page in the app's own words, never in the browser's box.
    const said = page.locator('.home p.error[role=alert]')
    await expect(said).toHaveText('Couldn’t import that file. This backup file is damaged or incomplete (it may not have finished downloading), or too big to open. Try another copy.')
    expect(Date.now() - t0).toBeLessThan(5000)
  }
  expect(await worlds()).toBe(before)

  // Import pages, from an Obsidian vault in a ZIP.
  await open(page, `/w/${world.slug}/settings?tab=data`)
  for (const vault of [zip64WithoutSizes('Notes/Wren.md'), zip([{ name: 'Notes/Wren.md', data: Buffer.from('A guide.') }, lyingBomb('Notes/huge.md')]), zip([hugeBomb('Notes/huge.md')])]) {
    await source(page, 'Obsidian').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault })
    await expect(importArea(page).locator('.error')).toHaveText(TOO_BIG)
  }

  // A map pack: read a piece at a time, so it's what really unpacks that counts.
  await open(page, `/w/${world.slug}/packs`)
  for (const pack of [zip([{ name: 'Pack/tile.png', packed: deflateRawSync(Buffer.from('x')), size: 1024 * 1024 * 1024 }]), zip([lyingBomb('Pack/tile.png')])]) {
    await page.locator('input[type=file]').first().setInputFiles({ name: 'tiles.zip', mimeType: 'application/zip', buffer: pack })
    await expect(page.getByText(`Couldn’t open that pack. ${TOO_BIG}`)).toBeVisible()
  }
})

test('a secret in an imported note stays hidden from players once its page is revealed', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const name = 'Import Test Duke'
  // Windows line endings, a ":::" line inside a secret comment, and a comment never closed.
  const note = [
    'The duke rules the river towns.',
    '%%GM: the duke leads the cult of Ysmer',
    ':::',
    'Real name: Varek Thornquill%%',
    'He hosts a feast each spring.',
    '%%Never closed: the feast is a trap for Halvane',
  ].join('\r\n')
  await open(page, `${w}/settings?tab=data`)
  await source(page, 'Obsidian').setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(note) })
  await importArea(page).getByRole('button', { name: /^Import 1 page/ }).click()
  await expect(importArea(page)).toContainText('Added 1 page')
  const made = (await rows(page, 'entities')).find((e) => e.worldId === world.id && e.name === name)!
  try {
    // Revealed, as the GM might do later.
    await putBack(page, 'entities', [[made.id, { ...(await getRecord(page, 'entities', made.id))!, visibility: 'players' }]])
    await setView(page, world, 'player')
    await open(page, `${w}/p/import-test-duke`)
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await expect(page.locator('main')).toContainText('The duke rules the river towns.')
    await expect(page.locator('main')).toContainText('He hosts a feast each spring.')
    for (const secret of ['Ysmer', 'Thornquill', 'Halvane']) await expect(page.locator('body')).not.toContainText(secret)
  } finally {
    await forget(page, 'entities', [made.id])
  }
})

test('a callout straight under a nested secret one leaves the words after it secret', async () => {
  const read = async (note: string) => (await planMarkdown(new Map([['V/N.md', new Blob([note])]]))).pages[0].body
  const open = async (note: string) => stripSecrets(await read(note))
  // (as Obsidian reads it, and as it was before callouts became quotes)
  expect(await open('Before.\n\n> > [!secret] a\n> [!note] b\nMarigold')).not.toContain('Marigold')
  expect(await read('Before.\n\n> > [!secret] a\n> [!note] b\nMarigold')).toContain('Marigold')
  // One of its own, after an empty line, is open as before.
  expect(await open('> > [!secret] a\n\n> [!note] b\nBluebell')).toContain('Bluebell')
})

test('an Obsidian secret callout stays hidden from players once its page is revealed (JOURNEYS-1)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const name = 'Import Test Rook'
  const note = [
    'Rook keeps the harbour lights.',
    '',
    '> [!secret] GM',
    '> She sank the Marigold herself.',
    '>',
    '> - Paid by Ysmerine',
    'and by the Varekson bank.',
    '',
    'Open to all on market days.',
    '',
    '> [!GM]- Her plan is Halvane',
    '# A heading of its own',
    '> [!note] The bell rings twice',
    '> > [!spoiler|wide]+ Tonight',
    '> > :::',
    '> > The Drowned Choir comes %%led by',
    '> > Odrick%% at dusk.',
    '>',
    '> Everyone hears it.',
    '',
    '- A list',
    '  > [!dm-notes] Thornquill is listening',
    '- its second line',
    '',
    '> [!info] GM only',
    '> The purse is Blackmere silver.',
    '',
    '> [!quote] The Secretary',
    '> Sign here, please.',
  ].join('\n')
  await open(page, `${w}/settings?tab=data`)
  await source(page, 'Obsidian').setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(note) })
  await importArea(page).getByRole('button', { name: /^Import 1 page/ }).click()
  await expect(importArea(page)).toContainText('Added 1 page')
  const made = (await rows(page, 'entities')).find((e) => e.worldId === world.id && e.name === name)!
  const secrets = ['Marigold', 'Ysmerine', 'Varekson', 'Halvane', 'Drowned Choir', 'Odrick', 'Thornquill', 'Blackmere']
  try {
    // The GM still reads all of it, in the boxes players never get, with no marks left over.
    await open(page, `${w}/p/import-test-rook`)
    for (const secret of secrets) await expect(page.locator('main .secret').filter({ hasText: secret }).first()).toBeVisible()
    for (const mark of ['[!secret]', '[!GM]', '[!spoiler', '[!dm-notes]', '[!info]']) await expect(page.locator('main')).not.toContainText(mark)
    await putBack(page, 'entities', [[made.id, { ...(await getRecord(page, 'entities', made.id))!, visibility: 'players' }]])
    await setView(page, world, 'player')
    await open(page, `${w}/p/import-test-rook`)
    for (const shown of ['Rook keeps the harbour lights.', 'Open to all on market days.', 'A heading of its own', 'The bell rings twice', 'Everyone hears it.', 'its second line', 'Sign here, please.'])
      await expect(page.locator('main')).toContainText(shown)
    for (const secret of secrets) await expect(page.locator('body')).not.toContainText(secret)
  } finally {
    await forget(page, 'entities', [made.id])
  }
})

test('Obsidian’s marks come in tidy: boxes as quotes with a bold heading, no highlight signs, no title said twice, and nothing secret comes loose (FIRSTRUN-16)', async () => {
  const read = async (name: string, lines: string[]) => (await planMarkdown(new Map([[`${name}.md`, new Blob([lines.join('\n')])]]))).pages[0].body
  expect(
    await read('The Low Quay', [
      '# The Low Quay',
      '',
      'Boats ==from the south== land here, ==[[Fees|a coin]] each==.',
      '',
      '> [!note] The bridge',
      '> It is ==old==.',
      '',
      '> [!warning]',
      '> Mind the step.',
      '',
      '> [!tip]- Written loosely',
      'with no mark on its second line',
      '',
      'Sums: a == b == c, `==kept==`, [map](https://a.example/?q==1==).',
      '```',
      '> [!note] ==code==',
      '```',
    ]),
  ).toBe(
    [
      'Boats from the south land here, [[Fees|a coin]] each.',
      '',
      '> **The bridge**',
      '>',
      '> It is old.',
      '',
      '> **Warning**',
      '>',
      '> Mind the step.',
      '',
      '> **Written loosely**',
      '>',
      '> with no mark on its second line',
      '',
      'Sums: a == b == c, `==kept==`, [map](https://a.example/?q==1==).',
      '```',
      '> [!note] ==code==',
      '```',
    ].join('\n'),
  )
  // Another heading at the top is the writer's own, and a name in the front matter is the page's name.
  expect(await read('Quay', ['# A place of boats', 'x'])).toBe('# A place of boats\nx')
  expect(await read('Quay', ['---', 'title: The Quay', '---', '## The Quay', 'x'])).toBe('x')

  // Secrets keep their boxes: marks taken off can't end one early, and a box inside a secret stays inside.
  const { stripSecrets } = await import('../src/Markdown')
  for (const lines of [
    ['Open.', ':::gm', 'The heir', '==:::==', 'is Varekson', ':::', 'Also open.'],
    ['Open.', '', '> [!secret] ==The heir==', '> > [!note] Who', '> > is Varekson', 'still Varekson', '> ==:::==', '> and Varekson again', '', 'Also open.'],
    ['Open.', '%%The heir', '> [!note] is', '==:::==', 'Varekson%%', 'Also open.'],
    ['Open.', '', '> [!note] ==GM only==', '> Varekson', '', 'Also open.'],
  ]) {
    const body = await read('Heir', lines)
    expect(body).toContain('Varekson')
    expect(stripSecrets(body)).not.toContain('Varekson')
    expect(stripSecrets(body)).toContain('Also open.')
  }
})

test('after an import: See them lists the new pages in one table where kinds are put right, and Undo takes back all but what was changed since (FIRSTRUN-17, 34)', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const vault = zip([
    { name: 'Vault/Places/Import Test Combe.md', data: Buffer.from('A village.\n\n![[combe.png]]') },
    { name: 'Vault/combe.png', data: picture },
    { name: 'Vault/Odds/Import Test Smith.md', data: Buffer.from('---\nlocation: "[[Import Test Combe]]"\n---\nShe shoes horses.') },
    { name: 'Vault/Odds/Import Test Reeve.md', data: Buffer.from('Keeps the tallies.') },
    // Already in the example: left out, and said.
    { name: 'Vault/Odds/The Sleepless.md', data: Buffer.from('Another.') },
  ])
  const ours = async () => (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
  const pictures = async () => (await rows(page, 'assets')).filter((a) => a.name === 'combe.png').length
  await open(page, `${w}/settings?tab=data`)
  const before = await getRecord(page, 'worlds', world.id)
  try {
    await source(page, 'Obsidian').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault })
    await importArea(page).getByRole('button', { name: 'Import 4 pages' }).click()
    await expect(importArea(page)).toContainText('✓ Added 3 pages. 1 was left out, because this world has a page of that name.')
    expect(await pictures()).toBe(1)

    // Undone straight away: nothing is left in the world, not even the picture (they wait in Recently deleted).
    await importArea(page).getByRole('button', { name: 'Undo the import' }).click()
    await expect(importArea(page)).toContainText('Import undone: 3 pages taken out again.')
    await expect(importArea(page).getByRole('link', { name: 'See them' })).toHaveCount(0)
    expect(await ours()).toEqual([])
    expect(await pictures()).toBe(0)
    expect((await rows(page, 'bin')).filter((b) => b.label === 'combe.png')).toHaveLength(1)

    // Again, and See them: every kind in one table, with its kind.
    await source(page, 'Obsidian').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault })
    await importArea(page).getByRole('button', { name: 'Import 4 pages' }).click()
    await importArea(page).getByRole('link', { name: 'See them' }).click()
    await expect(page).toHaveURL(/\/everything\?new=1$/)
    const table = page.getByRole('region', { name: 'New pages as a table' })
    await expect(table.getByRole('row')).toHaveCount(4)
    await expect(table.getByRole('row', { name: /^Tick Import Test Combe/ })).toContainText('Place')
    await expect(table.getByRole('row', { name: /^Tick Import Test Smith/ })).toContainText('Legend')
    // The guess put right for one of them.
    await table.getByRole('checkbox', { name: 'Tick Import Test Smith' }).check()
    const bar = page.getByRole('group', { name: 'The ticked pages' })
    await bar.getByRole('button', { name: 'Kind', exact: true }).click()
    await bar.getByLabel('The new kind for the ticked pages').selectOption({ label: 'NPC' })
    await bar.getByRole('button', { name: 'Change kind' }).click()
    await expect(page.locator('.undo-toast')).toContainText('“Import Test Smith” is an NPC now.')
    await expect(table.getByRole('row', { name: /^Tick Import Test Smith/ })).toContainText('NPC')
    expect((await ours()).every((e) => e.visibility === 'gm')).toBe(true)

    // Undo from here asks first. The page put right stays, and lets go of the place that goes.
    await page.getByRole('button', { name: 'Undo the import' }).click()
    await page.getByRole('dialog', { name: 'Undo the import?' }).getByRole('button', { name: 'Undo the import' }).click()
    await expect(page.locator('.undo-toast')).toContainText('Import undone: 2 pages taken out again. 1 changed since stays.')
    const left = await ours()
    expect(left.map((e) => e.name)).toEqual(['Import Test Smith'])
    expect(left[0].parentId).toBeUndefined()
    expect(await pictures()).toBe(0)

    // Players opening the address get the ordinary list.
    await setView(page, world, 'player')
    await open(page, `${w}/everything?new=1`)
    await expect(page.locator('.everything-grid')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Import Test Smith')
  } finally {
    await setView(page, world, 'gm')
    await forget(page, 'entities', (await ours()).map((e) => e.id))
    await forget(page, 'bin', (await rows(page, 'bin')).filter((b) => b.label === 'combe.png').map((b) => b.id))
    await forget(page, 'assets', (await rows(page, 'assets')).filter((a) => a.name === 'combe.png').map((a) => a.id))
    await page.evaluate((id) => localStorage.removeItem(`atlas.lastImport.${id}`), world.id)
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('undoing an import keeps what the world has come to use, and sends the rest to Recently deleted (review-b2-data S4)', async ({ page, world }) => {
  test.setTimeout(180_000)
  const w = `/w/${world.slug}`
  const names = ['Mill', 'Ferry', 'Toll', 'Bell', 'Weir', 'Lock', 'Quay']
  const articles = names.map((t) => ({ title: `Import Test ${t}`, content: t === 'Toll' ? 'Beside [b]the[/b] ferry.' : `A ${t.toLowerCase()}.` }))
  const ours = async () => (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
  const undo = async () => {
    await open(page, `${w}/everything?new=1`)
    await page.getByRole('button', { name: 'Undo the import' }).click()
    return page.getByRole('dialog', { name: 'Undo the import?' })
  }
  await open(page, `${w}/settings?tab=data`)
  const before = (await getRecord(page, 'worlds', world.id))!
  const session = (await rows(page, 'sessions')).find((x) => x.worldId === world.id)! as Row & { prep?: { scenes?: unknown[] } }
  const pin = (await rows(page, 'pins')).find((p) => p.worldId === world.id && p.kind === 'point' && !p.entityId) ?? (await rows(page, 'pins')).find((p) => p.worldId === world.id && p.kind === 'point')!
  const other = (await rows(page, 'entities')).find((e) => e.worldId === world.id && e.type === 'location')!
  const made: string[] = []
  try {
    await source(page, 'World Anvil').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(articles)) })
    await importArea(page).getByRole('button', { name: 'Import 7 pages' }).click()
    await expect(importArea(page)).toContainText('Added 7 pages')
    const id = Object.fromEntries((await ours()).map((e) => [e.name!.replace('Import Test ', ''), e.id]))
    made.push(...Object.values(id))
    // Used since, none of them edited: a scene (the Mill), a pin (the Ferry), a hook (the Toll), a link in another page (the Bell).
    const now = Date.now()
    await putBack(page, 'worlds', [[world.id, { ...before, gmScreen: { pages: [], rolls: [], ...(before.gmScreen as object), hooks: { [id.Toll]: [{ id: 'h1', text: 'The keeper owes the duke' }] } } } as Row]])
    await putBack(page, 'sessions', [[session.id, { ...session, prep: { ...session.prep, scenes: [...(session.prep?.scenes ?? []), { id: 'zz', text: 'At the mill', placeId: id.Mill }] } }]])
    await putBack(page, 'pins', [[pin.id, { ...pin, entityId: id.Ferry }]])
    await putBack(page, 'entities', [[other.id, { ...other, body: `${other.body}\n\nNear [[import test bell|the bell]].`, updatedAt: now }]])
    // And one worked on (the Weir).
    await putBack(page, 'entities', [[id.Weir, { ...(await getRecord(page, 'entities', id.Weir))!, gmNotes: 'Mine.', updatedAt: now }]])

    const ask = await undo()
    await expect(ask).toContainText('2 pages go to Recently deleted')
    await expect(ask).toContainText('1 you have changed since stays.')
    await expect(ask).toContainText('4 stay because something in this world uses them now')
    await ask.getByRole('button', { name: 'Undo the import' }).click()
    await expect(page.locator('.undo-toast')).toContainText('Import undone: 2 pages taken out again. 1 changed since stays. 4 stay because something in this world uses them now.')
    expect((await ours()).map((e) => e.name!.replace('Import Test ', '')).sort()).toEqual(['Bell', 'Ferry', 'Mill', 'Toll', 'Weir'])
    expect((await getRecord(page, 'pins', pin.id))!.entityId).toBe(id.Ferry)
    // The five that stayed are still found together, with nothing left to undo; also once the page is opened again (review-menders S4).
    for (const again of [false, true]) {
      if (again) await open(page, `${w}/everything?new=1`)
      await expect(page.getByRole('region', { name: 'New pages as a table' }).getByRole('row')).toHaveCount(6)
      await expect(page.getByRole('button', { name: 'Undo the import' })).toHaveCount(0)
    }

    // The two that went can be restored.
    await open(page, `${w}/settings?tab=data`)
    const gone = page.locator('li', { hasText: 'Import Test Quay' })
    await gone.getByRole('button', { name: 'Restore' }).click()
    await expect.poll(async () => (await ours()).length).toBe(6)
    expect((await getRecord(page, 'entities', id.Quay))!.body).toContain('A quay.')

    // A day on, the offer is gone; the list stays.
    await forget(page, 'entities', made)
    await source(page, 'World Anvil').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(articles.slice(0, 2))) })
    await importArea(page).getByRole('button', { name: 'Import 2 pages' }).click()
    await expect(importArea(page)).toContainText('Added 2 pages')
    made.push(...(await ours()).map((e) => e.id))
    await page.evaluate((k) => {
      const x = JSON.parse(localStorage.getItem(k)!)
      localStorage.setItem(k, JSON.stringify({ ...x, at: x.at - 25 * 3_600_000 }))
    }, `atlas.lastImport.${world.id}`)
    await open(page, `${w}/everything?new=1`)
    await expect(page.getByRole('region', { name: 'New pages as a table' }).getByRole('row')).toHaveCount(3)
    await expect(page.getByRole('button', { name: 'Undo the import' })).toHaveCount(0)
  } finally {
    await forget(page, 'entities', made)
    await forget(page, 'history', (await rows(page, 'history')).filter((h) => made.includes(h.entityId as string)).map((h) => h.id))
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'sessions', [[session.id, session]])
    await putBack(page, 'pins', [[pin.id, pin]])
    await putBack(page, 'entities', [[other.id, other]])
    await page.evaluate((k) => localStorage.removeItem(k), `atlas.lastImport.${world.id}`)
  }
})

test('pages without ids of their own all come in, from World Anvil and Kanka', async ({ page, world }) => {
  const articles = [
    { title: 'Import Test Mill', content: 'A [b]mill[/b] on the river.' },
    { title: 'Import Test Ferry', content: 'A ferry.' },
    // Two with the same id, as a hand-made file might have.
    { title: 'Import Test Toll', content: 'A toll bridge.', id: 'same' },
    { title: 'Import Test Bell', content: 'A bell tower.', id: 'same' },
  ]
  const characters = [
    { name: 'Import Test Lamplighter', entry: '<p>Lights the lamps.</p>' },
    { name: 'Import Test Ferryman', entry: '<p>Rows the ferry.</p>' },
  ]
  const ours = async () => (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await source(page, 'World Anvil').setInputFiles({ name: 'articles.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(articles)) })
    await importArea(page).getByRole('button', { name: 'Import 4 pages' }).click()
    await expect(importArea(page)).toContainText('Added 4 pages')
    await source(page, 'Kanka').setInputFiles({ name: 'characters.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(characters)) })
    await importArea(page).getByRole('button', { name: 'Import 2 pages' }).click()
    await expect(importArea(page)).toContainText('Added 2 pages')
    const made = await ours()
    expect(made.map((e) => e.name).sort()).toEqual([...articles.map((a) => a.title), ...characters.map((c) => c.name)].sort())
    expect(new Set(made.map((e) => e.id)).size).toBe(6)
  } finally {
    await forget(page, 'entities', (await ours()).map((e) => e.id))
  }
})

test('an Obsidian folder named after a note of the same kind puts the notes in it under that note', async ({ page, world }) => {
  const md = (type: string, text: string) => Buffer.from(`---\ntype: ${type}\n---\n${text}`)
  const vault = zip([
    { name: 'Vault/Factions/Import Test Guild.md', data: md('faction', 'A guild.') },
    { name: 'Vault/Factions/Import Test Guild/Import Test Dockhands.md', data: md('faction', 'Part of the guild.') },
    // A folder named after a note of another kind changes nothing.
    { name: 'Vault/Factions/Import Test Guild/Import Test Ledger.md', data: md('item', 'A ledger.') },
  ])
  const ours = async () => (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await source(page, 'Obsidian').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault })
    await importArea(page).getByRole('button', { name: 'Import 3 pages' }).click()
    await expect(importArea(page)).toContainText('Added 3 pages')
    const made = await ours()
    const by = (n: string) => made.find((e) => e.name === n) as { id: string; parentId?: string }
    expect(by('Import Test Dockhands').parentId).toBe(by('Import Test Guild').id)
    expect(by('Import Test Ledger').parentId).toBeUndefined()
    expect(by('Import Test Guild').parentId).toBeUndefined()
  } finally {
    await forget(page, 'entities', (await ours()).map((e) => e.id))
  }
})

test('an import that runs out of room adds nothing, and says so plainly', async ({ page, world }) => {
  const ours = async () => ({
    pages: (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test ')),
    files: (await rows(page, 'assets')).filter((a) => a.worldId === world.id && ['first.png', 'full.png'].includes(a.name ?? '')),
  })
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await fillUpFor(page, ['full.png'])
    // Two notes with a picture each; the device "fills up" at the second picture.
    await source(page, 'Obsidian').setInputFiles([
      { name: 'Import Test Quay.md', mimeType: 'text/markdown', buffer: Buffer.from('The quay. ![[first.png]]') },
      { name: 'Import Test Weir.md', mimeType: 'text/markdown', buffer: Buffer.from('The weir. ![[full.png]]') },
      { name: 'first.png', mimeType: 'image/png', buffer: DOT },
      { name: 'full.png', mimeType: 'image/png', buffer: DOT },
    ])
    await importArea(page).getByRole('button', { name: 'Import 2 pages' }).click()
    await expect(importArea(page).locator('.error')).toHaveText(
      'Not enough room on this device for these pages and their pictures, so nothing was added. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then try again.',
    )
    // Not the first page, nor its picture: nothing half done.
    expect(await ours()).toEqual({ pages: [], files: [] })
  } finally {
    const left = await ours()
    await forget(page, 'entities', left.pages.map((e) => e.id))
    await forget(page, 'assets', left.files.map((a) => a.id))
  }
})

test('the Files page says when the device is full, carries on with the rest, and asks before a very big file', async ({ page, world }, testInfo) => {
  const names = ['import-test-1.png', 'full.png', 'import-test-2.png', 'import-test-big.bin']
  const ours = async () => (await rows(page, 'assets')).filter((a) => a.worldId === world.id && names.includes(a.name ?? ''))
  try {
    await open(page, `/w/${world.slug}/assets`)
    await fillUpFor(page, ['full.png'])
    const upload = page.locator('label', { hasText: 'Upload files' }).locator('input[type=file]')
    await upload.setInputFiles([
      { name: 'import-test-1.png', mimeType: 'image/png', buffer: DOT },
      { name: 'full.png', mimeType: 'image/png', buffer: DOT },
      { name: 'import-test-2.png', mimeType: 'image/png', buffer: DOT },
    ])
    await expect(page.getByRole('alert')).toHaveText(
      'Not enough room on this device for “full.png”. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then upload it again.',
    )
    await expect.poll(async () => (await ours()).map((a) => a.name).sort()).toEqual(['import-test-1.png', 'import-test-2.png'])
    // Pictures in the grid load as they scroll into view.
    await expect(page.locator('.asset-tile img').first()).toHaveAttribute('loading', 'lazy')

    // Over 50 MB, the GM is asked first; saying no leaves it out.
    const big = testInfo.outputPath('import-test-big.bin')
    writeFileSync(big, Buffer.alloc(51 * 1024 * 1024))
    await upload.setInputFiles(big)
    const ask = page.getByRole('dialog', { name: 'Upload “import-test-big.bin” anyway?' })
    await expect(ask).toContainText('“import-test-big.bin” is 51.0 MB.')
    await ask.getByRole('button', { name: 'Leave it out' }).click()
    await expect(ask).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect((await ours()).map((a) => a.name)).not.toContain('import-test-big.bin')
  } finally {
    await forget(page, 'assets', (await ours()).map((a) => a.id))
  }
})

test('a backup can’t file map-pack pictures under a made-up account, or as another kind of file', async ({ page }) => {
  const W = crypto.randomUUID()
  const [packId, pieceId] = [crypto.randomUUID(), crypto.randomUUID()]
  const now = Date.now()
  const backup = {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'Import Test Packs', description: '', system: 'System agnostic', createdAt: now, updatedAt: now },
    campaigns: [],
    entities: [],
    maps: [],
    pins: [],
    sessions: [],
    assets: [],
    boards: [],
    sounds: [],
    packs: {
      packs: [{ id: packId, name: 'Someone’s pack', owner: '../another-account', pending: true }],
      pieces: [
        {
          ...{ id: pieceId, packId, label: 'Tree', group: 'Trees', scene: 'battle', cols: 1, rows: 1, rev: 1, updatedAt: now },
          versions: [{ w: 1, h: 1, ext: 'svg+xml', bytes: 68 }],
          owner: 'not-an-account/../../x',
          pending: true,
        },
        { id: '../escape', packId, label: 'Escape', group: 'Trees', scene: 'battle', cols: 1, rows: 1, rev: 1, updatedAt: now, versions: [{ w: 1, h: 1, ext: 'png', bytes: 68 }] },
      ],
      files: [`${pieceId}@1/0/full`, '../escape@1/0/full', 'not a key'],
    },
  }
  const file = zip([
    { name: 'world.json', data: Buffer.from(JSON.stringify(backup)) },
    { name: `packs/${pieceId}@1/0/full`, data: DOT },
    { name: 'packs/../escape@1/0/full', data: DOT },
  ])
  const made: string[] = []
  try {
    await open(page, '/')
    const had = new Set((await rows(page, 'worlds')).map((w) => w.id))
    await page.locator('input[type=file]').first().setInputFiles({ name: 'packs.zip', mimeType: 'application/zip', buffer: file })
    await expect.poll(async () => (await rows(page, 'worlds')).filter((w) => !had.has(w.id)).length).toBe(1)
    made.push((await rows(page, 'worlds')).find((w) => !had.has(w.id))!.id)

    await expect.poll(async () => (await rows<{ key: string }>(page, 'packFiles')).filter((f) => f.key.startsWith(pieceId)).length).toBe(1)
    const pack = (await rows<Record<string, unknown>>(page, 'packs')).find((p) => p.id === packId)!
    expect(pack.owner).toBeUndefined()
    expect(pack.pending).toBeUndefined()
    expect(pack.borrowed).toBe(true)
    const pieces = await rows<Record<string, unknown> & { versions: { ext: string }[] }>(page, 'packPieces')
    const piece = pieces.find((p) => p.id === pieceId)!
    expect(piece.owner).toBeUndefined()
    expect(piece.pending).toBeUndefined()
    expect(piece.versions[0].ext).toBe('png')
    expect(pieces.find((p) => p.id === '../escape')).toBeUndefined()
    const files = await rows<{ key: string; blob: { type: string } }>(page, 'packFiles')
    expect(files.filter((f) => f.key.startsWith(pieceId)).map((f) => f.blob.type)).toEqual(['image/png'])
    expect(files.find((f) => f.key.includes('escape'))).toBeUndefined()
  } finally {
    await forget(page, 'packFiles', [`${pieceId}@1/0/full`])
    await forget(page, 'packPieces', [pieceId])
    await forget(page, 'packs', [packId])
    await forget(page, 'worlds', made)
  }
})

test('a character sheet’s portrait is only fetched from the sites sheets come from', async ({ page, world }) => {
  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url()))
  const asked: string[] = []
  page.on('dialog', (d) => {
    asked.push(d.message())
    void d.dismiss()
  })
  const sheets: [string, string][] = [
    ['Import Test Tracked', 'https://tracker.example/pixel.png'],
    ['Import Test Router', 'http://192.168.1.10/portrait.png'],
    ['Import Test Printer', 'https://printer.local/portrait.png'],
    ['Import Test Beyond', 'https://www.dndbeyond.com/avatars/1/portrait.png'],
  ]
  const ours = async () => (await rows<Stored & { imageId?: string }>(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
  try {
    for (const [name, img] of sheets) {
      await open(page, `/w/${world.slug}/settings?tab=data`)
      await page.getByRole('button', { name: 'Import character sheet' }).click()
      const actor = { name, img, type: 'character', system: {}, items: [] }
      await page.locator('.sheet-way input[type=file]').setInputFiles({ name: 'actor.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(actor)) })
      await page.getByRole('button', { name: 'Add the character' }).click()
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    // Another website is never asked about or fetched from (the site's security policy would block it anyway).
    expect(asked).toHaveLength(0)
    expect(requested.some((u) => u.includes('tracker.example'))).toBe(false)
    // Never this computer's network, and never asked about.
    expect(requested.some((u) => u.includes('192.168.1.10') || u.includes('printer.local'))).toBe(false)
    // D&D Beyond is fetched without asking (the test refuses every request off this machine, so no picture comes).
    expect(requested.some((u) => u.startsWith('https://www.dndbeyond.com/avatars/'))).toBe(true)
    const made = await ours()
    expect(made.map((e) => e.name).sort()).toEqual(sheets.map(([n]) => n).sort())
    expect(made.every((e) => !e.imageId)).toBe(true)
  } finally {
    await forget(page, 'entities', (await ours()).map((e) => e.id))
  }
})

test('Markdown export keeps table lines, quest steps, clocks, event dates and who carries an item, and they import back', async ({ page, world }) => {
  test.setTimeout(120_000)
  const holder = world.dump.entities.find((e) => e.type === 'pc')!
  const base = { worldId: world.id, summary: '', body: 'Some text.', tags: [], gmNotes: '', visibility: 'gm', createdAt: 1, updatedAt: 1 }
  const made = [
    { ...base, id: 'export-test-table', type: 'table', name: 'Export Test Table', fields: [], entries: ['3x Two goblins', '# a GM note', 'You hear {Weather}'] },
    {
      ...base,
      id: 'export-test-quest',
      type: 'quest',
      name: 'Export Test Quest',
      fields: [],
      questStatus: 'active',
      objectives: [
        { id: 'o1', text: 'Find the key', done: true, known: true },
        { id: 'o2', text: 'The twist', done: false, known: false },
      ],
      rewards: [{ id: 'r1', text: '50 gold', known: true }],
      clocks: [{ id: 'c1', name: 'The flood', segments: 6, filled: 2, known: false }],
    },
    { ...base, id: 'export-test-event', type: 'event', name: 'Export Test Event', fields: [], eventDate: 'Year of Ash', eventEra: 'campaign', eventWhen: { year: 1490, month: 3, day: 14 }, eventEnd: { year: 1491, month: 0, day: 2 } },
    { ...base, id: 'export-test-item', type: 'item', name: 'Export Test Item', fields: [], heldBy: holder.id, quantity: 3 },
  ]
  await open(page, `/w/${world.slug}/settings?tab=data`)
  await putBack(page, 'entities', made.map((e) => [e.id, e] as [string, typeof e]))
  let back: Stored[] = []
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), importArea(page).getByRole('button', { name: /Download pages as Markdown/ }).click()])
    const files = unzipSync(new Uint8Array(readFileSync(await download.path())))
    const file = (name: string) => {
      const key = Object.keys(files).find((k) => k.endsWith(`/${name}.md`))
      expect(key, name).toBeTruthy()
      return strFromU8(files[key!])
    }
    const table = file('Export Test Table')
    expect(table).toContain('## Table lines\n\n- 3x Two goblins\n- # a GM note\n- You hear {Weather}')
    const quest = file('Export Test Quest')
    expect(quest).toContain('quest status: active')
    expect(quest).toContain('## Quest steps\n\n- [x] Find the key')
    expect(quest).toContain('## Quest steps (GM only)\n\n- [ ] The twist')
    expect(quest).toContain('## Rewards\n\n- [ ] 50 gold')
    expect(quest).toContain('## Clocks (GM only)\n\n- The flood: 2/6')
    const event = file('Export Test Event')
    expect(event).toContain('date: "Year of Ash"')
    expect(event).toContain('calendar date: 1490-3-14')
    expect(event).toContain('era: during the campaign')
    const item = file('Export Test Item')
    expect(item).toContain(`held by: "[[${holder.name}]]"`)
    expect(item).toContain('quantity: 3')

    // The same files, imported back under new names, come in with all of it.
    const again = [
      ['Import Test Table', table],
      ['Import Test Quest', quest],
      ['Import Test Event', event],
      ['Import Test Item', item],
    ].map(([name, text]) => ({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) }))
    await source(page, 'Obsidian').setInputFiles(again)
    await importArea(page).getByRole('button', { name: /^Import 4 pages/ }).click()
    await expect(importArea(page)).toContainText('Added 4 pages')
    back = (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Import Test '))
    const got = (name: string) => back.find((e) => e.name === name) as unknown as Record<string, unknown>
    expect(got('Import Test Table').type).toBe('table')
    expect(got('Import Test Table').entries).toEqual(['3x Two goblins', '# a GM note', 'You hear {Weather}'])
    expect(got('Import Test Table').body).toBe('Some text.')
    const q = got('Import Test Quest')
    expect(q.questStatus).toBe('active')
    expect((q.objectives as { text: string; done: boolean; known: boolean }[]).map(({ text, done, known }) => ({ text, done, known }))).toEqual([
      { text: 'Find the key', done: true, known: true },
      { text: 'The twist', done: false, known: false },
    ])
    expect((q.rewards as { text: string; given: boolean; known: boolean }[]).map(({ text, given, known }) => ({ text, given, known }))).toEqual([{ text: '50 gold', given: false, known: true }])
    expect((q.clocks as { name: string; segments: number; filled: number; known: boolean }[]).map(({ name, segments, filled, known }) => ({ name, segments, filled, known }))).toEqual([
      { name: 'The flood', segments: 6, filled: 2, known: false },
    ])
    expect(q.body).toBe('Some text.')
    const ev = got('Import Test Event')
    expect([ev.eventDate, ev.eventEra, ev.eventWhen, ev.eventEnd]).toEqual(['Year of Ash', 'campaign', { year: 1490, month: 3, day: 14 }, { year: 1491, month: 0, day: 2 }])
    expect(ev.fields).toEqual([])
    const it = got('Import Test Item')
    expect([it.heldBy, it.quantity]).toEqual([holder.id, 3])
  } finally {
    await forget(page, 'entities', [...made.map((e) => e.id), ...back.map((e) => e.id)])
  }
})
