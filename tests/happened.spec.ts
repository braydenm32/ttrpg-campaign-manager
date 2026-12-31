import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { Entity, HappenedNote } from '../src/db'
import { splitSecrets } from '../src/secretText'
import { readHappening } from '../src/happened/fromNote'
import { kindsFor, lineHash, linesNaming, moveHappened, needlesOf, otherNameAt, placesFor, proposeFor, replaceAside, swapAsideIn, theirsOf, withAside, type Wording } from '../src/happened/sums'
import { secretNamesInPlain } from '../src/links'

/**
 * “Something happened…” (src/happened/, the owner's 16a to 20a).
 *
 * Without a browser: the quick note's reading (who and what), the modest new wordings (only the
 * clause now untrue), and the GM-only passage put beside a line players read and swapped in later,
 * never touching a marker line and never changing what players get beyond the new words.
 *
 * In the example world, on a laptop and a phone: Odile Fairweather dies from her page's More menu;
 * the box counts the lines, records with one Undo, and leaves a “Still says…” card on her page and on
 * Cinderford; Use this, Edit it and Leave it each with Undo; the Desk counts the pages; Tell players
 * now. LEAKS: unticked, what players get of every page is exactly what it was (the passage never
 * reaches them); told, they get only what the review listed. Renamed and Changed hands. The chip at
 * the Lectern. Each test puts the world back as it was.
 */

/** The sums, on the laptop only (the same on a phone). */
function sums(name: string, body: () => void) {
  test(name, ({ device }) => {
    test.skip(device !== 'laptop', 'sums: the same on a phone')
    body()
  })
}

const pg = (more: Partial<Entity>) => ({ id: 'p', worldId: 'w', type: 'npc', name: 'X', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

const odile = pg({ id: 'o', name: 'Odile Fairweather', aliases: ['the Reeve'], visibility: 'players' })
const town = pg({
  id: 't',
  type: 'location',
  name: 'Cinderford',
  visibility: 'players',
  summary: 'A grey town.',
  fields: [{ key: 'Ruler', value: 'Reeve Odile Fairweather; garrison Captain Ilse Marrow' }, { key: 'Steward', value: 'Odile Fairweather', to: 'o', gm: true }],
  body: 'Reeve Odile Fairweather runs the town.\n\n:::gm\nOdile Fairweather owes the Concord.\n:::\n\nThe Reeve holds court on Wardday.\n\n:::for Varra\nOdile winked at you.\n:::',
  gmNotes: 'Odile Fairweather fears the lantern.',
})
const ilse = pg({ id: 'i', name: 'Ilse Marrow', visibility: 'players', body: 'She answers to [[Odile Fairweather|the Reeve]] in town.' })
const ev = pg({ id: 'e', type: 'event', name: 'Odile is made Reeve', visibility: 'players', body: 'Odile Fairweather takes the chain.' })
const pages = [odile, town, ilse, ev]

sums('a quick note is read for who and what happened, or for nothing', () => {
  const people = [odile, ilse, town, pg({ id: 'c', type: 'item', name: 'The Melted Crown' }), pg({ id: 'q', type: 'quest', name: 'Find Odile' })]
  expect(readHappening('Odile died in the night, found in the Reeve’s house', people)).toMatchObject({ page: { id: 'o' }, kind: 'died' })
  expect(readHappening('odile Fairweather was killed', people)).toMatchObject({ page: { id: 'o' }, kind: 'died' })
  expect(readHappening('Ilse Marrow arrested at the gate', people)).toMatchObject({ page: { id: 'i' }, kind: 'captured' })
  expect(readHappening('We sold the Melted Crown to Vexa', people)).toMatchObject({ page: { id: 'c' }, kind: 'hands' })
  // Nothing happened, no page named, a first name with no capital, or a thing that can't happen to that page.
  expect(readHappening('Odile poured the wine', people)).toBeUndefined()
  expect(readHappening('Someone died in the night', people)).toBeUndefined()
  expect(readHappening('odile died', people)).toBeUndefined()
  expect(readHappening('Cinderford died', people)).toBeUndefined()
  // Who moved is before the word, never the place after it; a last name does as well as a first (SESSION-13).
  expect(readHappening('Odile moved to Cinderford', people)).toMatchObject({ page: { id: 'o' }, kind: 'moved' })
  expect(readHappening('We went to Cinderford', people)).toBeUndefined()
  expect(readHappening('Marrow died in the night', people)).toMatchObject({ page: { id: 'i' }, kind: 'died' })
  expect(readHappening('Marrow died in the night', [...people, pg({ id: 'm2', name: 'Bram Marrow' })])).toBeUndefined()
  // Two pages with the same first name: the first name alone names nobody.
  expect(readHappening('Odile died', [...people, pg({ id: 'o2', name: 'Odile Brask' })])).toBeUndefined()
  expect(kindsFor(pg({ type: 'quest' }))).toEqual([])
  expect(kindsFor(pg({ type: 'item' }))).toContain('hands')
})

sums('a one-word other name counts only written as a name: with its capital, inside a sentence (PAGES-12)', () => {
  const at = (piece: string, name = 'Still') => {
    const f = otherNameAt(piece, name)
    return f && piece.slice(0, f.at) + '^' + piece.slice(f.at)
  }
  // The everyday word, in any place it can have a capital by chance.
  for (const plain of ['he is still alive', 'Still, the door held.', '**Still** waters run deep.', '- Still no news', '> Still here', 'It held. Still, she went.', 'She waited… Still nothing.', 'He said, “Still here.”', 'Mind this: Still nothing.', '## What the Still Keep', '| Varra | Still waiting |', 'Ask at [[The Still House]].', 'a distillery'])
    expect(at(plain), plain).toBeUndefined()
  // The name.
  expect(at('a girl called Still who draws')).toBe('a girl called ^Still who draws')
  expect(at('still, it was Still who drew it')).toBe('still, it was ^Still who drew it')
  expect(at('Dr. Still draws')).toBe('Dr. ^Still draws')
  expect(at('known to everyone as “Still”.')).toBe('known to everyone as “^Still”.')
  expect(at("that's Still's")).toBe("that's ^Still's")
  expect(at('Varra; Still')).toBe('Varra; ^Still')
  // The whole of a detail, or of a table's cell, is a name too.
  expect(at('Still')).toBe('^Still')
  expect(at('| Varra | Still |')).toBe('| Varra | ^Still |')
  // Two words or more are found as they always were.
  expect(at('The reeve holds court.', 'the Reeve')).toBe('^The reeve holds court.')
  // The new words go after the name, never after the everyday word before it.
  const sabe = pg({ id: 's', name: 'Sabe Hallows', aliases: ['Still'] })
  const w: Wording = { kind: 'died', date: '', needles: needlesOf(sabe, [sabe], 'died') }
  expect(proposeFor({ piece: 'We still ask what Still drew.', part: 'body' }, w)).toBe('We still ask what Still (died) drew.')
  // The quick note reads it the same way, and at the start of a note when what it did comes right after it.
  expect(readHappening('The guard is dead and the gate is still shut', [sabe])).toBeUndefined()
  expect(readHappening('Still, the guard died', [sabe])).toBeUndefined()
  expect(readHappening('They found Still, killed in the night', [sabe])).toMatchObject({ page: { id: 's' }, kind: 'died' })
  expect(readHappening('Still was killed in the night', [sabe])).toMatchObject({ page: { id: 's' }, kind: 'died' })
})

sums('the lines that name a page, who reads each, and the new wording changes only what is now untrue', () => {
  const n = needlesOf(odile, pages, 'died')
  const found = linesNaming(odile, pages, n)
  const at = (rowId: string, part: string) => found.filter((f) => f.rowId === rowId && f.part === part)
  expect(at('t', 'field:0')[0]).toMatchObject({ readers: 'players', detail: 'Ruler' })
  expect(at('t', 'field:1')[0]).toMatchObject({ readers: 'gm' })
  expect(at('t', 'body').map((f) => [f.piece, f.readers, f.byOther ?? ''])).toEqual([
    ['Reeve Odile Fairweather runs the town.', 'players', ''],
    ['Odile Fairweather owes the Concord.', 'gm', ''],
    ['The Reeve holds court on Wardday.', 'players', 'the Reeve'],
    ['Odile winked at you.', 'some', 'Odile'],
  ])
  expect(at('t', 'gmNotes')[0].readers).toBe('gm')
  // A [[link]] that names the page by another name is the page itself.
  expect(at('i', 'body')[0].byOther).toBeUndefined()
  expect(at('e', 'body')[0].history).toBe(true)
  // Kept per list of pages: the same answer, not worked out again.
  expect(linesNaming(odile, pages, n)).toBe(found)

  const w: Wording = { kind: 'died', date: '14 Ashfall 3011 AW', needles: n }
  expect(proposeFor(at('t', 'field:0')[0], w)).toBe('none since Reeve Odile Fairweather died (14 Ashfall 3011 AW); garrison Captain Ilse Marrow')
  expect(proposeFor(at('t', 'body')[0], w)).toBe('Reeve Odile Fairweather (died 14 Ashfall 3011 AW) runs the town.')
  expect(proposeFor(at('i', 'body')[0], w, { index: new Map([['odile fairweather', odile]]), id: 'o' })).toBe('She answers to [[Odile Fairweather|the Reeve]] (died 14 Ashfall 3011 AW) in town.')
  expect(proposeFor({ piece: '### Odile Fairweather', part: 'body' }, w)).toBeUndefined()
  expect(proposeFor({ piece: 'Odile Fairweather’s house', part: 'body' }, { ...w, kind: 'hands', toName: 'the party' })).toBe('Odile Fairweather’s (with the party since 14 Ashfall 3011 AW) house')
  expect(proposeFor({ piece: 'Ask Odile Fairweather at the Ford.', part: 'body' }, { kind: 'renamed', date: '', toName: 'Mother Odile', needles: { name: 'Odile Fairweather', others: [] } })).toBe('Ask Mother Odile at the Ford.')
  expect(proposeFor({ piece: 'Odile Fairweather (died 14 Ashfall 3011 AW) ruled.', part: 'body' }, w)).toBeUndefined()
})

sums('a line players read gets its new words beside it, GM only, and they are swapped in only as they were made', () => {
  const body = town.body
  const line = 'Reeve Odile Fairweather runs the town.'
  const newLine = 'Reeve Odile Fairweather (died 14 Ashfall 3011 AW) runs the town.'
  const next = withAside(body, line, newLine)!
  expect(next).toContain(`${line}\n:::gm\n${newLine}\n:::`)
  // Players' copy is exactly what it was, and the new words are nowhere in it.
  expect(theirsOf(next)).toBe(theirsOf(body))
  expect(theirsOf(next)).not.toContain('died')
  // Never a second time, never for a line inside a passage, never words that would open or close one.
  expect(withAside(next, line, newLine)).toBeUndefined()
  expect(withAside(body, 'Odile Fairweather owes the Concord.', 'x')).toBeUndefined()
  expect(withAside(body, 'Odile winked at you.', 'x')).toBeUndefined()
  expect(withAside(body, line, ':::')).toBeUndefined()
  expect(withAside(body, line, ':::gm')).toBeUndefined()
  expect(withAside(body, line, 'two\nlines')).toBeUndefined()
  // Swapped in: the old line and the passage go, the new words stand in its place, nothing else changes for players.
  const told = swapAsideIn(next, line, newLine)!
  expect(told).toBe(body.replace(line, newLine))
  expect(theirsOf(told)).toBe(theirsOf(body).replace(line, newLine))
  // A passage the GM changed since (another line in it) is left alone.
  expect(swapAsideIn(next.replace(`${newLine}\n:::`, `${newLine}\nShe was poisoned.\n:::`), line, newLine)).toBeUndefined()
  expect(swapAsideIn(body, line, newLine)).toBeUndefined()
  expect(lineHash('a  b')).toBe(lineHash('a b'))
})

sums('Moved never offers a place inside the page itself (H7); a newer wording replaces only its own passage; names already read are no news', () => {
  const realm = pg({ id: 'r', type: 'location', name: 'The Realm' })
  const city = pg({ id: 'c', type: 'location', name: 'The City', parentId: 'r' })
  const ward = pg({ id: 'w', type: 'location', name: 'The Ward', parentId: 'c' })
  const other = pg({ id: 'x', type: 'location', name: 'Elsewhere' })
  const all = [realm, city, ward, other]
  expect(placesFor(realm, all, true).map((e) => e.id)).toEqual(['x'])
  expect(placesFor(realm, all).map((e) => e.id)).toEqual(['c', 'w', 'x'])
  const line = 'Reeve Odile Fairweather runs the town.'
  const was = withAside(town.body, line, 'Reeve Odile Fairweather (captured) runs the town.')!
  const next = replaceAside(was, line, 'Reeve Odile Fairweather (captured) runs the town.', 'Reeve Odile Fairweather (died) runs the town.')!
  expect(next).toBe(town.body.replace(line, `${line}\n:::gm\nReeve Odile Fairweather (died) runs the town.\n:::`))
  expect(theirsOf(next)).toBe(theirsOf(town.body))
  expect(replaceAside(was, line, 'words the GM wrote', 'x')).toBeUndefined()
  const vault = pg({ id: 'v', type: 'location', name: 'The Black Vault' })
  expect(secretNamesInPlain('Marta (held at The Black Vault) keeps the inn.', [vault], 'Marta keeps the inn.')).toEqual(['The Black Vault'])
  expect(secretNamesInPlain('Marta (died) keeps The Black Vault.', [vault], 'Marta keeps The Black Vault.')).toEqual([])
  // A rename is news even when the page was already named by its old name.
  expect(secretNamesInPlain('Ask the Hollow Duke.', [{ ...vault, name: 'The Hollow Duke', aliases: ['The Black Vault'] }], 'Ask The Black Vault.')).toEqual(['The Hollow Duke'])
})

sums('a backup moves the notes to the new ids', () => {
  const note: HappenedNote = { kind: 'hands', at: 1, event: 'e', to: 'party', dealt: { t: ['body:x'] }, asides: { t: ['h'] }, closed: ['i'] }
  const moved = moveHappened({ o: note, o2: { kind: 'moved', at: 2, to: 't' } }, (x) => `new-${x}`)!
  expect(moved['new-o']).toMatchObject({ event: 'new-e', to: 'party', dealt: { 'new-t': ['body:x'] }, asides: { 'new-t': ['h'] }, closed: ['new-i'] })
  expect(moved['new-o2'].to).toBe('new-t')
})

/* ———————— In the example world ———————— */

const STORES = ['entities', 'worlds', 'pins', 'sessions']
type Snap = Record<string, Row[]>

async function snapshot(page: Page): Promise<Snap> {
  if (page.url() === 'about:blank') await open(page, '/')
  return page.evaluate(
    (stores) =>
      new Promise<Snap>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(stores, 'readonly')
          const out: Snap = {}
          for (const s of stores) tx.objectStore(s).getAll().onsuccess = (e) => (out[s] = (e.target as IDBRequest).result)
          tx.oncomplete = () => {
            idb.close()
            resolve(out)
          }
        }
      }),
    STORES,
  )
}

async function restore(page: Page, snap: Snap) {
  await page.evaluate(
    (snap) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(Object.keys(snap), 'readwrite')
          for (const [s, rows] of Object.entries(snap)) {
            const st = tx.objectStore(s)
            st.clear()
            for (const r of rows) st.put(r)
          }
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
        }
      }),
    snap,
  )
}

/** What players get of every page of the world, as player_view sends a page: only pages they can see, without GM notes, GM-only passages, locked details or an unknown status. */
function theirs(rows: Row[], worldId: string) {
  const out: Record<string, unknown> = {}
  for (const r of rows as unknown as Entity[]) {
    if (r.worldId !== worldId || r.visibility !== 'players' || r.template) continue
    const strip = (t: string | undefined) =>
      splitSecrets(t ?? '')
        .filter((s) => s.kind === 'text')
        .map((s) => s.body)
        .join('\n')
    out[r.id] = {
      name: r.name,
      type: r.type,
      summary: strip(r.summary),
      body: strip(r.body),
      fields: r.fields.filter((f) => !f.gm).map((f) => [f.key, f.value, f.to ?? '']),
      status: r.statusKnown ? (r.status ?? null) : null,
      heldBy: r.heldBy ?? null,
      parentId: r.parentId ?? null,
      tags: r.tags,
      event: r.type === 'event' ? [r.eventWhen ?? null, r.eventDate ?? null] : null,
    }
  }
  return out
}

const toast = (page: Page) => page.locator('.undo-toast')
const card = (page: Page) => page.getByRole('region', { name: 'Still says' })
/** A long card is one line until “Go through them” is pressed (21a). */
const unfold = async (page: Page) => {
  await expect(card(page).first()).toBeVisible()
  const go = card(page).getByRole('button', { name: 'Go through them' })
  if (await go.count()) await go.first().click()
}

async function openBox(page: Page, slug: string, pageSlug: string, name: string) {
  await open(page, `/w/${slug}/p/${pageSlug}`)
  await page.locator('.page-more-toggle').click()
  await page.getByRole('button', { name: 'Something happened…' }).click()
  const box = page.getByRole('dialog', { name: `Something happened to ${name}` })
  await expect(box).toBeVisible()
  return box
}

const noteOf = async (page: Page, worldId: string, pageId: string) => ((await getRecord(page, 'worlds', worldId)) as { gmScreen?: { happened?: Record<string, HappenedNote> } }).gmScreen?.happened?.[pageId]

test('Odile dies from her page: one box, one Undo, a card on her page and on Cinderford, and nothing players read changes', async ({ page, world, device }) => {
  test.setTimeout(120_000)
  const snap = await snapshot(page)
  const o = world.page('Odile Fairweather')
  const ledger: Row = { ...(world.page('Odile Fairweather') as unknown as Row), id: 'test-hap-ledger', name: 'ZZ Ledger of debts', type: 'lore', visibility: 'gm', summary: '', body: 'Odile Fairweather owes the ferryman.', gmNotes: '', fields: [], aliases: [], tags: [], relations: [], status: undefined, statusKnown: undefined, parentId: undefined, imageId: undefined }
  await putBack(page, 'entities', [['test-hap-ledger', ledger]])
  const before = theirs((await snapshot(page)).entities, world.id)
  try {
    // The whole recording's Undo first.
    let box = await openBox(page, world.slug, world.pageSlug('Odile Fairweather'), 'Odile Fairweather')
    await expect(box.getByRole('radio', { name: 'Died' })).toHaveAttribute('aria-checked', 'true')
    await expect(box.locator('.hap-later')).toContainText(/\d+ lines on \d+ pages name them/)
    await expect(box.locator('.hap-later')).toContainText('more use another name')
    await expect(box.getByRole('checkbox', { name: /Tell players/ })).not.toBeChecked()
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('Odile Fairweather dies')
    const n1 = await noteOf(page, world.id, o.id)
    expect(n1).toMatchObject({ kind: 'died', waits: true })
    expect(n1!.told).toBeUndefined()
    const evRow = (await getRecord(page, 'entities', n1!.event!)) as unknown as Entity
    expect(evRow).toMatchObject({ type: 'event', name: 'Odile Fairweather dies', visibility: 'gm' })
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => getRecord(page, 'entities', n1!.event!)).toBeUndefined()
    await expect.poll(async () => noteOf(page, world.id, o.id)).toBeUndefined()
    expect(((await getRecord(page, 'entities', o.id)) as unknown as Entity).status).toBe(o.status)

    // Again, for real.
    box = await openBox(page, world.slug, world.pageSlug('Odile Fairweather'), 'Odile Fairweather')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('wait on a “Still says…” card')
    const note = (await noteOf(page, world.id, o.id))!
    // LEAKS: nothing players get of any page changed, and the event is GM only.
    expect(theirs((await snapshot(page)).entities, world.id)).toEqual(before)

    // Her page's card lists the lines elsewhere; the other names are folded away.
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Odile Fairweather')}`)
    const mine = card(page)
    // A long card is one line, and what players weren't told stands in the page's own strip of facts (PAGES-20, JOURNEYS-21).
    const lines = Number((await mine.locator('header p').innerText()).match(/^(\d+) lines on \d+ pages still read as before\.$/)![1])
    expect(lines).toBeGreaterThan(3)
    expect((await mine.boundingBox())!.height).toBeLessThan(device === 'phone' ? 140 : 70)
    await expect(mine.locator('.hap-line')).toHaveCount(0)
    await expect(page.locator('.page-facts')).toContainText('Dead · players not told')
    await expect(page.locator('.page-facts')).not.toContainText('Alive')
    if (device === 'phone') expect((await page.locator('.page-facts').getByRole('button', { name: 'Tell players' }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    await mine.getByRole('button', { name: 'Go through them' }).press('Enter')
    await expect(mine.getByRole('button', { name: 'Fold them away' })).toBeFocused()
    await expect(mine).toContainText('Odile Fairweather: died')
    await expect(mine.getByRole('link', { name: 'Cinderford', exact: true }).first()).toBeVisible()
    await expect(mine.getByRole('button', { name: /lines? that use another name/ })).toHaveAttribute('aria-expanded', 'false')
    await expect(mine.getByRole('button', { name: 'Tell players now' })).toBeVisible()

    // On the GM-only ledger: Use this changes the line in place, with its own Undo.
    await open(page, `/w/${world.slug}/p/test-hap-ledger`)
    const lc = card(page)
    await expect(lc).toContainText('This page still reads as before')
    await lc.getByRole('button', { name: 'Use this' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', 'test-hap-ledger'))?.body)).toMatch(/^Odile Fairweather \(died .*\) owes the ferryman\.$/)
    await expect(lc).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', 'test-hap-ledger'))?.body)).toBe('Odile Fairweather owes the ferryman.')
    // Edit it: the GM's own words.
    await card(page).getByRole('button', { name: 'Edit it' }).click()
    await card(page).getByRole('textbox').fill('The late Odile Fairweather owed the ferryman.')
    await card(page).getByRole('button', { name: 'Save my words' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', 'test-hap-ledger'))?.body)).toBe('The late Odile Fairweather owed the ferryman.')
    await expect(card(page)).toHaveCount(0)

    // On Cinderford, a page players read: the Ruler detail waits for players; the description gets a GM-only passage beside it.
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Cinderford')}`)
    const tc = card(page)
    await unfold(page)
    await expect(tc).toContainText('This page still reads as before')
    const ruler = tc.locator('.hap-line').filter({ hasText: 'Detail · Ruler' })
    await expect(ruler).toContainText('waits until you tell them')
    await expect(ruler.getByRole('button', { name: 'Use this' })).toHaveCount(0)
    const desc = tc.locator('.hap-line').filter({ hasText: 'runs the town' }).first()
    // A phone's buttons are 44 px, one column.
    if (device === 'phone') expect((await desc.getByRole('button', { name: 'Use this' }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    await desc.getByRole('button', { name: 'Use this' }).click()
    const town = world.page('Cinderford')
    await expect.poll(async () => String((await getRecord(page, 'entities', town.id))?.body)).toContain(':::gm\nReeve [[Odile Fairweather]] (died')
    // LEAKS: the passage never reaches players.
    expect(theirs((await snapshot(page)).entities, world.id)).toEqual(before)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', town.id))?.body)).toBe(town.body)
    await card(page).locator('.hap-line').filter({ hasText: 'runs the town' }).first().getByRole('button', { name: 'Use this' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', town.id))?.body)).toContain(':::gm')
    // Leave it, with Undo.
    await expect(ruler).toBeVisible()
    await ruler.getByRole('button', { name: 'Leave it' }).click()
    await expect(ruler).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(card(page).locator('.hap-line').filter({ hasText: 'Detail · Ruler' })).toBeVisible()

    // As a player, Cinderford reads as it did.
    const asPlayer = await page.context().newPage()
    await setView(asPlayer, world, 'player')
    await open(asPlayer, `/w/${world.slug}/p/${world.pageSlug('Cinderford')}`)
    await expect(asPlayer.locator('main')).toContainText('runs the town')
    await expect(asPlayer.locator('main')).not.toContainText('died 14')
    await expect(asPlayer.getByRole('region', { name: 'Still says' })).toHaveCount(0)
    // Her own page keeps the status players know, with no word that something waits.
    await open(asPlayer, `/w/${world.slug}/p/${world.pageSlug('Odile Fairweather')}`)
    await expect(asPlayer.locator('.page-facts')).toContainText('Alive')
    await expect(asPlayer.locator('body')).not.toContainText(/not told|Tell players|\bDead\b/)
    await asPlayer.close()

    // The Desk counts the pages, quietly, and opens the first.
    await open(page, `/w/${world.slug}`)
    const need = page.locator('.needs-you .need').filter({ hasText: 'still speak of Odile Fairweather as alive' })
    await expect(need).toBeVisible()
    await expect(need).toHaveClass(/quiet/)

    // Tell players now: the review says what goes; status, event and the waiting words go out, and one Undo takes them back.
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Odile Fairweather')}`)
    // From the strip of facts, the same review as the card's own button.
    await page.locator('.page-facts').getByRole('button', { name: 'Tell players' }).click()
    const review = page.getByRole('dialog').filter({ hasText: 'Tell players' })
    await expect(review).toContainText('Odile Fairweather’s page shows Dead')
    await expect(review).toContainText('On the timeline: “Odile Fairweather dies”')
    await expect(review).toContainText('On Cinderford:')
    await expect(review.getByRole('button', { name: 'Keep it GM only' })).toBeVisible()
    await review.getByRole('button', { name: 'Tell players', exact: true }).click()
    await expect(toast(page)).toContainText('Players told')
    await expect.poll(async () => ((await getRecord(page, 'entities', o.id)) as unknown as Entity).statusKnown && ((await getRecord(page, 'entities', o.id)) as unknown as Entity).status).toBe('dead')
    const after = theirs((await snapshot(page)).entities, world.id)
    const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    // Only what the review listed: her page, the event, Cinderford's one line.
    expect(changed.sort()).toEqual([o.id, note.event!, town.id].sort())
    expect((after[town.id] as { body: string }).body).toMatch(/Reeve \[\[Odile Fairweather\]\] \(died [^)]*\) runs the town/)
    expect(String((await getRecord(page, 'entities', town.id))?.body)).not.toContain(':::gm\nReeve [[Odile')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => theirs((await snapshot(page)).entities, world.id)).toEqual(before)
  } finally {
    await restore(page, snap)
  }
})

test('the quick note at the Lectern offers to record it, and the note still goes into What happened', async ({ page, world }) => {
  const snap = await snapshot(page)
  try {
    const s1 = world.session(1)
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const note = page.getByRole('textbox', { name: 'Quick note' })
    await note.fill('Odile died in the night')
    const chip = page.getByRole('button', { name: 'Odile Fairweather died? Record it…' })
    await expect(chip).toBeVisible()
    await note.fill('Odile poured the wine')
    await expect(chip).toHaveCount(0)
    await note.fill('Odile died in the night')
    await note.press('Enter')
    await expect.poll(async () => String((await getRecord(page, 'sessions', s1.id))?.happened ?? '')).toContain('Odile died in the night')
    // Added as usual: the chip stays for that line.
    await chip.click()
    const box = page.getByRole('dialog', { name: 'Something happened to Odile Fairweather' })
    await expect(box).toContainText('It is in What happened already.')
    await expect(box.getByRole('textbox', { name: /In a line/ })).toHaveValue('Odile died in the night')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('Odile Fairweather dies')
    // Only once in What happened.
    const happened = String((await getRecord(page, 'sessions', s1.id))?.happened ?? '')
    expect(happened.split('Odile died in the night').length).toBe(2)
    await expect(chip).toHaveCount(0)
  } finally {
    await restore(page, snap)
  }
})

test('renamed: links follow, the old name stays one of its names, and Undo puts every page back', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same box on a phone (the first test walks it there)')
  const snap = await snapshot(page)
  try {
    const before = snap.entities
    // A GM-only person, so nothing waits.
    const p = (before as unknown as Entity[]).find((e) => e.worldId === world.id && e.type === 'npc' && e.visibility === 'gm' && !e.template)!
    const box = await openBox(page, world.slug, world.pageSlug(p.name), p.name)
    await box.getByRole('radio', { name: 'Renamed' }).click()
    await expect(box.getByRole('button', { name: 'Record it' })).toBeDisabled()
    await box.getByPlaceholder(p.name).fill('ZZ New Name')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText(`${p.name} becomes ZZ New Name`)
    const now = (await getRecord(page, 'entities', p.id)) as unknown as Entity
    expect(now.name).toBe('ZZ New Name')
    expect(now.aliases).toContain(p.name)
    const note = (await noteOf(page, world.id, p.id))!
    expect(note).toMatchObject({ kind: 'renamed', from: p.name })
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', p.id)) as unknown as Entity).name).toBe(p.name)
    const back = (await snapshot(page)).entities as unknown as Entity[]
    // Every page that was there reads as it did (History keeps versions apart, so compare the words).
    const words = (list: Entity[]) => Object.fromEntries(list.filter((e) => e.worldId === world.id).map((e) => [e.id, [e.name, e.body, e.summary, e.gmNotes, JSON.stringify(e.fields), JSON.stringify(e.aliases ?? [])]]))
    expect(words(back)).toEqual(words(before as unknown as Entity[]))
  } finally {
    await restore(page, snap)
  }
})

test('changed hands: the item goes to the party, the event is GM only for a GM-only page, and Undo takes it back', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same box on a phone')
  const snap = await snapshot(page)
  try {
    const crown = world.page('The Melted Crown')
    expect(crown.visibility).toBe('gm')
    const box = await openBox(page, world.slug, world.pageSlug('The Melted Crown'), 'The Melted Crown')
    await box.getByRole('radio', { name: 'Changed hands' }).click()
    await expect(box).toContainText('page is GM only, so the event stays GM only too')
    await box.getByRole('button', { name: 'The party' }).click()
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('The Melted Crown passes to the party')
    expect(((await getRecord(page, 'entities', crown.id)) as unknown as Entity).heldBy).toBe('party')
    const note = (await noteOf(page, world.id, crown.id))!
    expect(((await getRecord(page, 'entities', note.event!)) as unknown as Entity).visibility).toBe('gm')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', crown.id)) as unknown as Entity).heldBy).toBe(crown.heldBy)
  } finally {
    await restore(page, snap)
  }
})

test('told at once: the review lists her status and the event, and players get only those', async ({ page, world }) => {
  const snap = await snapshot(page)
  const before = theirs(snap.entities, world.id)
  try {
    const o = world.page('Odile Fairweather')
    const box = await openBox(page, world.slug, world.pageSlug('Odile Fairweather'), 'Odile Fairweather')
    await box.getByRole('checkbox', { name: /Tell players/ }).check()
    await box.getByRole('button', { name: 'Record it' }).click()
    const review = page.getByRole('dialog').filter({ hasText: 'Tell players: Odile Fairweather dies?' }).last()
    await expect(review).toContainText('Odile Fairweather’s page shows Dead')
    await expect(review).toContainText('On the timeline')
    await review.getByRole('button', { name: 'Tell players', exact: true }).click()
    await expect(toast(page)).toContainText('players told')
    const note = (await noteOf(page, world.id, o.id))!
    const after = theirs((await snapshot(page)).entities, world.id)
    const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    expect(changed.sort()).toEqual([o.id, note.event!].sort())
    expect((after[o.id] as { status: string }).status).toBe('dead')
  } finally {
    await restore(page, snap)
  }
})

/* ———————— Leaks: words players read never gain a GM-only page's name unasked (round 4 fixes) ———————— */

/**
 * What players get, as strictly as player_view sends it: `theirs` above, and a link detail to a page
 * they can't see goes with its whole detail, as the server and `playersDetails` leave it out.
 */
function theirsStrict(rows: Row[], worldId: string) {
  const out = theirs(rows, worldId)
  const seen = new Set((rows as unknown as Entity[]).filter((r) => r.worldId === worldId && r.visibility === 'players').map((r) => r.id))
  for (const r of rows as unknown as Entity[]) {
    const mine = out[r.id] as { fields: string[][] } | undefined
    if (mine) mine.fields = mine.fields.filter(([, , to]) => !to || seen.has(to))
  }
  return out
}

/** Test pages: a visible person, a GM-only place and a GM-only lord, a visible inn that names her, a ring she holds. */
function leakRows(world: { page: (n: string) => unknown; id: string }) {
  const base = world.page('Odile Fairweather') as unknown as Row
  const row = (id: string, more: Record<string, unknown>): Row => ({ ...base, id, summary: '', body: '', gmNotes: '', fields: [], aliases: [], tags: [], relations: [], status: undefined, statusKnown: undefined, parentId: undefined, imageId: undefined, heldBy: undefined, revealedTo: undefined, ...more })
  return {
    marta: row('test-leak-marta', { name: 'Marta Quill', type: 'npc', visibility: 'players', status: 'alive', statusKnown: true }),
    vault: row('test-leak-vault', { name: 'The Black Vault', type: 'location', visibility: 'gm' }),
    vex: row('test-leak-vex', { name: 'Lord Vexmoor', type: 'npc', visibility: 'gm' }),
    inn: row('test-leak-inn', {
      name: 'ZZ The Copper Kettle',
      type: 'location',
      visibility: 'players',
      summary: 'Marta Quill keeps the inn.',
      body: 'Marta Quill keeps the inn by the ford.\n\nThe ale is good.',
      fields: [{ key: 'Cook', value: 'Marta Quill' }],
    }),
    ring: row('test-leak-ring', { name: 'ZZ Signet Ring', type: 'item', visibility: 'players', heldBy: 'test-leak-marta' }),
  }
}

const ask = (page: Page) => page.getByRole('dialog').last()
const hapLine = (page: Page, where: string) => card(page).locator('.hap-line').filter({ hasText: where }).first()

test('LEAK (H1): told it was a capture at a GM-only place, Use this and Edit it ask before the place’s name reaches players', async ({ page, world }) => {
  test.setTimeout(120_000)
  const snap = await snapshot(page)
  const r = leakRows(world)
  await putBack(page, 'entities', Object.entries(r).map(([, x]) => [x.id, x]))
  const before = theirsStrict((await snapshot(page)).entities, world.id)
  const leaks = async () => JSON.stringify(theirsStrict((await snapshot(page)).entities, world.id))
  try {
    // Captured, held at The Black Vault, players told: the review goes, and the place's name doesn't (its link detail goes to nobody).
    const box = await openBox(page, world.slug, r.marta.id, 'Marta Quill')
    await box.getByRole('radio', { name: 'Captured' }).click()
    await box.getByRole('combobox', { name: 'Held at' }).fill('Black Vault')
    await page.locator('.page-picker-list button').filter({ hasText: 'The Black Vault' }).first().click()
    await box.getByRole('checkbox', { name: /Tell players/ }).check()
    await box.getByRole('button', { name: 'Record it' }).click()
    await ask(page).getByRole('button', { name: 'Tell players', exact: true }).click()
    await expect(toast(page)).toContainText('players told')
    const note = (await noteOf(page, world.id, r.marta.id))!
    expect(note.told).toBe(true)
    const told = theirsStrict((await snapshot(page)).entities, world.id)
    const changed = Object.keys({ ...before, ...told }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(told[k]))
    expect(changed.sort()).toEqual([r.marta.id, note.event!].sort())
    expect(await leaks()).not.toContain('Black Vault')

    // On the inn, a page players read: the description's Use this asks, and Keep it GM only puts the words beside the line.
    await open(page, `/w/${world.slug}/p/${r.inn.id}`)
    const desc = hapLine(page, 'Description')
    await expect(desc).toContainText('Marta Quill keeps the inn by the ford')
    await desc.getByRole('button', { name: 'Use this' }).click()
    await expect(ask(page)).toContainText('Put a GM-only name where players read it?')
    await expect(ask(page)).toContainText('The Black Vault')
    await expect(ask(page).getByRole('button', { name: 'Keep it GM only' })).toBeFocused()
    await ask(page).getByRole('button', { name: 'Keep it GM only' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', r.inn.id))?.body)).toContain(':::gm\nMarta Quill (captured')
    expect(await leaks()).not.toContain('Black Vault')
    expect(theirsStrict((await snapshot(page)).entities, world.id)[r.inn.id]).toEqual(before[r.inn.id])

    // The summary: asked, and Leave the line as it is writes nothing.
    await hapLine(page, 'Summary').getByRole('button', { name: 'Use this' }).click()
    await expect(ask(page)).toContainText('The Black Vault')
    await ask(page).getByRole('button', { name: 'Leave the line as it is' }).click()
    expect(String((await getRecord(page, 'entities', r.inn.id))?.summary)).toBe('Marta Quill keeps the inn.')

    // Edit it on the detail: the GM's own words are checked too; written only when the GM says so, with Undo.
    const cook = hapLine(page, 'Detail · Cook')
    await cook.getByRole('button', { name: 'Edit it' }).click()
    await cook.getByRole('textbox').fill('Marta Quill, now in The Black Vault')
    await cook.getByRole('button', { name: 'Save my words' }).click()
    await expect(ask(page)).toContainText('The Black Vault')
    await ask(page).getByRole('button', { name: 'Leave the line as it is' }).click()
    expect(await leaks()).not.toContain('Black Vault')
    await cook.getByRole('button', { name: 'Save my words' }).click()
    await ask(page).getByRole('button', { name: 'Write it, players read it' }).click()
    await expect.poll(leaks).toContain('Black Vault')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(leaks).not.toContain('Black Vault')

    // A wording with no GM-only name in it goes straight in, as before.
    await card(page).locator('.hap-line').filter({ hasText: 'Detail · Cook' }).first().getByRole('button', { name: 'Edit it' }).click()
    await card(page).getByRole('textbox').fill('Marta Quill, taken by the watch')
    await card(page).getByRole('button', { name: 'Save my words' }).click()
    await expect.poll(async () => JSON.stringify((await getRecord(page, 'entities', r.inn.id))?.fields)).toContain('taken by the watch')
  } finally {
    await restore(page, snap)
  }
})

test('LEAK (H2): the review reads the event’s own name, so a GM-only holder or place is named before it goes', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same review on a phone (the capture test walks it there)')
  test.setTimeout(120_000)
  const snap = await snapshot(page)
  const r = leakRows(world)
  await putBack(page, 'entities', Object.entries(r).map(([, x]) => [x.id, x]))
  const before = theirsStrict((await snapshot(page)).entities, world.id)
  const leaks = async () => JSON.stringify(theirsStrict((await snapshot(page)).entities, world.id))
  try {
    // Changed hands to Lord Vexmoor, Tell players ticked: the review warns by the event's name, and Keep it GM only keeps everything.
    let box = await openBox(page, world.slug, r.ring.id, 'ZZ Signet Ring')
    await box.getByRole('radio', { name: 'Changed hands' }).click()
    await box.getByRole('combobox', { name: 'Who has it now' }).fill('Vexmoor')
    await page.locator('.page-picker-list button').filter({ hasText: 'Lord Vexmoor' }).first().click()
    await box.getByRole('checkbox', { name: /Tell players/ }).check()
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(ask(page)).toContainText('ZZ Signet Ring passes to Lord Vexmoor')
    await expect(ask(page)).toContainText('These GM only pages are named in it, so players will read their names: Lord Vexmoor.')
    await ask(page).getByRole('button', { name: 'Keep it GM only' }).click()
    await expect(toast(page)).toContainText('ZZ Signet Ring passes to Lord Vexmoor')
    expect(theirsStrict((await snapshot(page)).entities, world.id)).toEqual(before)
    // Tell players now on the card says it again, and Keep it GM only changes nothing.
    await open(page, `/w/${world.slug}/p/${r.ring.id}`)
    await card(page).getByRole('button', { name: 'Tell players now' }).click()
    await expect(ask(page)).toContainText('Lord Vexmoor')
    await expect(ask(page)).toContainText('These GM only pages are named in it')
    await ask(page).getByRole('button', { name: 'Keep it GM only' }).click()
    expect(await leaks()).not.toContain('Vexmoor')
    await restore(page, snap)
    await putBack(page, 'entities', Object.entries(r).map(([, x]) => [x.id, x]))

    // Moved to The Black Vault, told: warned by the event's name too.
    box = await openBox(page, world.slug, r.marta.id, 'Marta Quill')
    await box.getByRole('radio', { name: 'Moved' }).click()
    await box.getByRole('combobox', { name: 'Now at' }).fill('Black Vault')
    await page.locator('.page-picker-list button').filter({ hasText: 'The Black Vault' }).first().click()
    await box.getByRole('checkbox', { name: /Tell players/ }).check()
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(ask(page)).toContainText('players will read their names: The Black Vault.')
    await ask(page).getByRole('button', { name: 'Back' }).click()
    await expect(box).toBeVisible()
    expect(await leaks()).not.toContain('Black Vault')
  } finally {
    await restore(page, snap)
  }
})

test('H5: a capture not yet told, then a death: nothing is lost or orphaned, and one Tell players now tells both', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  test.setTimeout(120_000)
  const snap = await snapshot(page)
  const r = leakRows(world)
  await putBack(page, 'entities', Object.entries(r).map(([, x]) => [x.id, x]))
  try {
    let box = await openBox(page, world.slug, r.marta.id, 'Marta Quill')
    await box.getByRole('radio', { name: 'Captured' }).click()
    await box.getByRole('combobox', { name: 'Held at' }).fill('Black Vault')
    await page.locator('.page-picker-list button').filter({ hasText: 'The Black Vault' }).first().click()
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('Marta Quill is captured')
    const n1 = (await noteOf(page, world.id, r.marta.id))!
    expect(n1).toMatchObject({ kind: 'captured', waits: true, pending: { status: 'captured' }, locked: ['held at'] })
    // The capture's words wait beside the inn's line, GM only.
    await open(page, `/w/${world.slug}/p/${r.inn.id}`)
    await hapLine(page, 'Description').getByRole('button', { name: 'Use this' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', r.inn.id))?.body)).toContain(':::gm\nMarta Quill (captured')

    // Then she dies, still untold.
    box = await openBox(page, world.slug, r.marta.id, 'Marta Quill')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('Marta Quill dies')
    const n2 = (await noteOf(page, world.id, r.marta.id))!
    expect(n2).toMatchObject({ kind: 'died', pending: { status: 'dead' }, locked: ['held at'], events: [n1.event] })
    expect(Object.keys(n2.asides ?? {})).toEqual([r.inn.id])
    // The newer words take the earlier ones' place beside the same line: one passage, never two.
    await open(page, `/w/${world.slug}/p/${r.inn.id}`)
    await hapLine(page, 'Description').getByRole('button', { name: 'Use this' }).click()
    await expect.poll(async () => String((await getRecord(page, 'entities', r.inn.id))?.body)).toContain(':::gm\nMarta Quill (died')
    const body = String((await getRecord(page, 'entities', r.inn.id))?.body)
    expect(body.split(':::gm').length).toBe(2)
    expect(body).not.toContain('captured')

    // One Tell players now: both events, her status, the Held at detail unlocked, the inn's line swapped in, no passage left behind.
    await open(page, `/w/${world.slug}/p/${r.marta.id}`)
    await card(page).getByRole('button', { name: 'Tell players now' }).click()
    await expect(ask(page)).toContainText('Marta Quill is captured')
    await expect(ask(page)).toContainText('Marta Quill dies')
    await ask(page).getByRole('button', { name: 'Tell players', exact: true }).click()
    await expect(toast(page)).toContainText('Players told')
    const m = (await getRecord(page, 'entities', r.marta.id)) as unknown as Entity
    expect([m.status, m.statusKnown]).toEqual(['dead', true])
    expect(m.fields.find((f) => f.key === 'Held at')?.gm).toBeUndefined()
    for (const id of [n1.event!, n2.event!]) expect(((await getRecord(page, 'entities', id)) as unknown as Entity).visibility).toBe('players')
    const inn = String((await getRecord(page, 'entities', r.inn.id))?.body)
    expect(inn).not.toContain(':::')
    expect(inn).toMatch(/^Marta Quill \(died [^)]*\) keeps the inn by the ford\./)
    // The Black Vault's name still reaches nobody: its link detail goes with it.
    expect(JSON.stringify(theirsStrict((await snapshot(page)).entities, world.id))).not.toContain('Black Vault')
  } finally {
    await restore(page, snap)
  }
})

test('H6 and H12: a page shown to some players by name is told to them; Leave the rest says what still waits; a detail the GM locked stays locked', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  test.setTimeout(120_000)
  const snap = await snapshot(page)
  const r = leakRows(world)
  const letter = { ...r.ring, id: 'test-leak-letter', name: 'ZZ Sealed Letter', visibility: 'gm', revealedTo: ['u-sam'], heldBy: undefined, fields: [{ key: 'Destroyed', value: 'Not that anyone knows', gm: true }] }
  await putBack(page, 'entities', [...Object.entries(r).map(([, x]) => [x.id, x] as [string, Row]), [letter.id, letter]])
  try {
    // Renamed while one player reads it: the change waits, and the card offers to tell the players it was shown to.
    const box = await openBox(page, world.slug, letter.id, 'ZZ Sealed Letter')
    await box.getByRole('radio', { name: 'Renamed' }).click()
    await box.getByPlaceholder('ZZ Sealed Letter').fill('ZZ Opened Letter')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('ZZ Sealed Letter becomes ZZ Opened Letter')
    expect(((await getRecord(page, 'entities', letter.id)) as unknown as Entity).name).toBe('ZZ Sealed Letter')
    await open(page, `/w/${world.slug}/p/${letter.id}`)
    await card(page).getByRole('button', { name: 'Tell the players it was shown to' }).click()
    await expect(ask(page)).toContainText('Only 1 player read ZZ Sealed Letter’s page, so only they are told')
    await expect(ask(page)).toContainText('ZZ Sealed Letter is called ZZ Opened Letter')
    await ask(page).getByRole('button', { name: 'Tell 1 player', exact: true }).click()
    await expect(toast(page)).toContainText('1 player told')
    const now = (await getRecord(page, 'entities', letter.id)) as unknown as Entity
    expect(now.name).toBe('ZZ Opened Letter')
    const note = (await noteOf(page, world.id, letter.id))!
    const ev = (await getRecord(page, 'entities', note.event!)) as unknown as Entity
    // The event goes to that player alone, never to everyone.
    expect([ev.visibility, ev.revealedTo]).toEqual(['gm', ['u-sam']])
    expect(now.fields[0].gm).toBe(true)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', letter.id)) as unknown as Entity).name).toBe('ZZ Sealed Letter')

    // Destroyed, told to that player: the GM's own lock on the Destroyed detail stays (H12).
    const box2 = await openBox(page, world.slug, letter.id, 'ZZ Sealed Letter')
    await box2.getByRole('radio', { name: 'Destroyed' }).click()
    await box2.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('ZZ Sealed Letter is destroyed')
    await open(page, `/w/${world.slug}/p/${letter.id}`)
    await card(page).getByRole('button', { name: 'Tell the players it was shown to' }).click()
    await ask(page).getByRole('button', { name: 'Tell 1 player', exact: true }).click()
    await expect(toast(page)).toContainText('1 player told')
    expect(((await getRecord(page, 'entities', letter.id)) as unknown as Entity).fields.find((f) => f.key === 'Destroyed')?.gm).toBe(true)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await restore(page, snap)
    await putBack(page, 'entities', [[letter.id, letter]])

    // Renamed while shown, then nobody reads it any more: Leave the rest says the name waits and makes it for the GM alone, with Undo.
    const box3 = await openBox(page, world.slug, letter.id, 'ZZ Sealed Letter')
    await box3.getByRole('radio', { name: 'Renamed' }).click()
    await box3.getByPlaceholder('ZZ Sealed Letter').fill('ZZ Burnt Letter')
    await box3.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('becomes ZZ Burnt Letter')
    await putBack(page, 'entities', [[letter.id, { ...((await getRecord(page, 'entities', letter.id)) as Row), revealedTo: undefined }]])
    await open(page, `/w/${world.slug}/p/${letter.id}`)
    await card(page).getByRole('button', { name: 'Leave the rest' }).click()
    await expect(ask(page)).toContainText('The new name, ZZ Burnt Letter, has not been applied yet')
    await ask(page).getByRole('button', { name: 'Make it, then leave the rest' }).click()
    await expect(toast(page)).toContainText('Made, and the rest are left as they are')
    await expect.poll(async () => ((await getRecord(page, 'entities', letter.id)) as unknown as Entity).name).toBe('ZZ Burnt Letter')
    expect(await noteOf(page, world.id, letter.id)).toBeUndefined()
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', letter.id)) as unknown as Entity).name).toBe('ZZ Sealed Letter')
    await expect.poll(async () => (await noteOf(page, world.id, letter.id))?.pending?.name).toBe('ZZ Burnt Letter')
  } finally {
    await restore(page, snap)
  }
})

test('H3: Undo puts back only what the recording changed, and leaves a change made since', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const snap = await snapshot(page)
  const r = leakRows(world)
  await putBack(page, 'entities', Object.entries(r).map(([, x]) => [x.id, x]))
  try {
    const box = await openBox(page, world.slug, r.vex.id, 'Lord Vexmoor')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect(toast(page)).toContainText('Lord Vexmoor dies')
    const note = (await noteOf(page, world.id, r.vex.id))!
    expect(((await getRecord(page, 'entities', r.vex.id)) as unknown as Entity).status).toBe('dead')
    // Meanwhile (another tab, a cloud pull): his page is written again, and so is a page the recording never touched.
    const vexNow = (await getRecord(page, 'entities', r.vex.id)) as Row
    await putBack(page, 'entities', [
      [r.vex.id, { ...vexNow, summary: 'Written since.' }],
      [r.inn.id, { ...r.inn, summary: 'Also written since.' }],
    ])
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => getRecord(page, 'entities', note.event!)).toBeUndefined()
    expect((await getRecord(page, 'entities', r.vex.id))?.summary).toBe('Written since.')
    expect((await getRecord(page, 'entities', r.inn.id))?.summary).toBe('Also written since.')
  } finally {
    await restore(page, snap)
  }
})
