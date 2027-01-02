import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity } from '../src/db'
import { whatChanged, plainWords } from '../src/historyDiff'
import { kindsToMake } from '../src/pickerMake'
import { mergedPage, mergeHides, mergeWhy } from '../src/mergePages'
import { pagesNamedIn } from '../src/story'

/**
 * Pages, round 3 (the owner's answer 15, “All”), the sums, without a browser:
 *
 * History (15e, src/historyDiff.ts) says which heading or detail changed and the words around it,
 * never raw Markdown or a count of letters. A page picker (15a, src/pickerMake.tsx) offers to make
 * the kinds it lists.
 */

const laptop = test.extend({})
const sums = test.extend({})
sums.skip(({ device }) => device !== 'laptop', 'sums: the same on a phone')

const page = (more: Partial<Entity> = {}) =>
  ({ id: 'p', worldId: 'w', type: 'npc', name: 'Posy', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], ...more }) as Entity

sums('History says which heading or detail changed, with the words around it (15e)', () => {
  const old = page({
    body: '### What the world knows\nShe runs the [[Barge Clans]] from the old ferry.\n\n### Habits\nShe drinks.\n:::gm\nShe is a spy.\n:::',
    fields: [{ key: 'Faction', value: 'Barge Clans' }],
    tags: ['ferry'],
  })
  const now = page({
    body: '### What the world knows\nShe runs the [[Barge Clans]] from the new ferry.\n\n### Habits\nShe drinks.\n:::gm\nShe is a spy.\n:::',
    fields: [{ key: 'Faction', value: 'The Reed Guild' }, { key: 'Age', value: '52' }],
    tags: ['ferry', 'weir'],
  })
  const list = whatChanged(old, now)
  const body = list.find((c) => c.where.startsWith('Description'))!
  expect(body.where).toBe('Description, under “What the world knows”')
  expect(body.was).toBe('old')
  expect(body.now).toBe('new')
  expect(body.before).toContain('Barge Clans from the')
  expect(body.after).toBe('ferry.')
  expect(JSON.stringify(list)).not.toMatch(/letters|\[\[|:::/)
  expect(list.find((c) => c.where === 'Detail “Faction”')).toMatchObject({ was: 'Barge Clans', now: 'The Reed Guild' })
  expect(list.find((c) => c.where === 'Detail “Age”')).toMatchObject({ note: 'added', now: '52' })
  expect(list.find((c) => c.where === 'Tags')).toMatchObject({ now: 'weir' })
  expect(whatChanged(now, now)).toEqual([])
  expect(plainWords('[[Kettle|the bargeman]] **ran**')).toBe('the bargeman ran')
})

sums('a page picker offers to make the kinds it lists, else the usual few (15a)', () => {
  const p = (type: Entity['type'], customType?: string) => page({ type, ...(customType ? { customType } : {}) })
  expect(kindsToMake([p('location'), p('location')])).toEqual([{ type: 'location' }])
  expect(kindsToMake([p('npc'), p('npc'), p('location')]).map((k) => k.type)).toEqual(['npc', 'location'])
  expect(kindsToMake([p('custom', 'fam')])).toEqual([{ type: 'custom', customType: 'fam' }])
  expect(kindsToMake([]).map((k) => k.type)).toEqual(['npc', 'location', 'faction', 'item'])
})

sums('merging folds a page in, and never widens what players see (15f)', () => {
  const keep = page({ id: 'k', name: 'Posy', visibility: 'players', body: 'Posy runs the barges.', fields: [{ key: 'Faction', value: 'Barge Clans' }], tags: ['ferry'] })
  const twin = page({ id: 'g', name: 'Barge-Mother Posy', visibility: 'players', summary: 'The same woman.', body: 'She owes the Weir.', gmNotes: 'A spy.', fields: [{ key: 'Faction', value: 'Reed Guild' }, { key: 'Age', value: '52' }], tags: ['weir'], relations: [{ id: 'r', to: 'x', kind: 'owes', known: true }] })
  const out = mergedPage(keep, twin)
  expect(out.body).toContain('### From “Barge-Mother Posy”')
  expect(out.body).toContain('She owes the Weir.')
  expect(out.gmNotes).toContain('A spy.')
  expect(out.fields.map((f) => f.key)).toEqual(['Faction', 'Faction (from Barge-Mother Posy)', 'Age'])
  expect(out.tags).toEqual(['ferry', 'weir'])
  expect(out.aliases).toEqual(['Barge-Mother Posy'])
  expect(out.relations?.[0]).toMatchObject({ to: 'x', known: true })
  expect(out.visibility).toBe('players')

  // A GM-only page into a visible one: its words go to the GM notes, everything else stays hidden.
  const secret = { ...twin, visibility: 'gm' as const }
  const hid = mergedPage(keep, secret)
  expect(mergeHides(secret, keep)).toBe(true)
  expect(hid.body).toBe(keep.body)
  expect(hid.gmNotes).toContain('She owes the Weir.')
  expect(hid.fields.filter((f) => f.key !== 'Faction').every((f) => f.gm)).toBe(true)
  expect(hid.tags).toEqual(['ferry'])
  expect(hid.gmTags).toEqual(['weir'])
  expect(hid.aliases).toBeUndefined()
  expect(hid.relations?.[0].known).toBeUndefined()
  expect(hid.visibility).toBe('players')

  // A GM-only page shown by name to one player takes in only what that player was shown too.
  const forSam = { ...keep, visibility: 'gm' as const, revealedTo: ['sam'] }
  expect(mergeWhy(secret, forSam)).toBe('hidden')
  expect(mergeWhy({ ...secret, revealedTo: ['sam', 'kit'] }, forSam)).toBeUndefined()
  expect(mergeWhy(secret, { ...keep, visibility: 'gm' as const })).toBeUndefined()
  // A page of one campaign goes only to that campaign's players: folded into a page others read, it is kept from them.
  const ofA = { ...twin, campaignId: 'a' }
  expect(mergeWhy(ofA, keep)).toBe('campaign')
  expect(mergeWhy(ofA, { ...keep, campaignId: 'b' })).toBe('campaign')
  expect(mergeWhy(ofA, { ...keep, campaignId: 'a' })).toBeUndefined()
  expect(mergeWhy(ofA, { ...keep, campaignId: 'a', type: 'pc' as const })).toBe('campaign')
  expect(mergeWhy(ofA, { ...keep, visibility: 'gm' as const })).toBeUndefined()
  expect(mergeWhy(twin, { ...keep, campaignId: 'b' })).toBeUndefined()
  expect(mergedPage(keep, ofA).body).toBe(keep.body)
  // The kept page sat somewhere under the merged one: it takes its place, so nothing ends up inside itself.
  expect(mergedPage({ ...keep, parentId: 'district' }, { ...twin, parentId: 'realm' }, true).parentId).toBe('realm')
})

sums('the story writer knows a person by their first name and a page without its “The” (15j)', () => {
  const p = (id: string, name: string, type: Entity['type'] = 'npc') => page({ id, name, type })
  const pages = [p('isolde', 'Queen Isolde Varn'), p('tobin', 'Tobin Varn'), p('maren', 'Maren Varn'), p('clans', 'The Barge Clans', 'faction'), p('will', 'Will Pike'), p('ada1', 'Ada Pennock'), p('ada2', 'Ada Crane')]
  const named = (text: string) => pagesNamedIn(text, pages).map((e) => e.id).sort()
  expect(named('Isolde sent Tobin to the Barge Clans, and Maren wept.')).toEqual(['clans', 'isolde', 'maren', 'tobin'])
  // A first name only with a capital, and never one two people share.
  expect(named('I will go.')).toEqual([])
  expect(named('Will went.')).toEqual(['will'])
  expect(named('Ada laughed.')).toEqual([])
  // A whole name counts once, not again for its first name.
  expect(named('Tobin Varn rode out.')).toEqual(['tobin'])
})

// ---------------------------------------------------------------------------------------------
// In the app
// ---------------------------------------------------------------------------------------------

const blank = (worldId: string, more: Record<string, unknown>) => {
  const now = Date.now()
  return { id: crypto.randomUUID(), worldId, type: 'npc', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now, ...more } as Row & { name: string }
}

/** Takes away the test's pages and every earlier version of them. */
async function forget(page: Page, ids: string[]) {
  await putBack(page, 'entities', ids.map((id) => [id, null]))
  await page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('history', 'readwrite')
          const all = tx.objectStore('history').getAll()
          all.onsuccess = () => {
            for (const v of all.result as { id: string; entityId: string }[]) if (ids.includes(v.entityId)) tx.objectStore('history').delete(v.id)
          }
          tx.oncomplete = () => (req.result.close(), resolve())
          tx.onerror = () => reject(tx.error)
        }
      }),
    ids,
  )
}

laptop.describe('on a laptop', () => {
  laptop.skip(({ device }) => device !== 'laptop', 'the laptop')

  laptop('a picker makes the page a name asks for, a tag opens every page with it, and a tie reads right from both pages (15a, 15b, 15c)', async ({ page, world }) => {
    const a = blank(world.id, { name: 'ZZ Kettle Brindle', visibility: 'players', tags: ['zz-ferry'] })
    const b = blank(world.id, { name: 'ZZ Posy Reed', visibility: 'players', tags: ['zz-ferry'], type: 'location' })
    a.relations = [{ id: 'zz-r', to: b.id, kind: 'answers to', known: true }]
    await open(page, `/w/${world.slug}`)
    await putBack(page, 'entities', [[a.id, a], [b.id, b]])
    let made: string | undefined
    try {
      // 15c: on the other page the words read the plain way round, the other page first.
      await open(page, `/w/${world.slug}/p/${b.id}`)
      const rels = page.locator('.relation-list')
      await expect(rels).toContainText('ZZ Kettle Brindle answers to ZZ Posy Reed')
      await expect(page.locator('.relations')).not.toContainText('other side')

      // 15b: the tag is a link to every page with it, of every kind.
      await page.locator('.entity-side .tags, .tags').getByRole('link', { name: 'zz-ferry' }).first().click()
      await expect(page).toHaveURL(/everything\?tag=zz-ferry/)
      await expect(page.locator('.everything-found')).toContainText('ZZ Kettle Brindle')
      await expect(page.locator('.everything-found')).toContainText('ZZ Posy Reed')

      // 15a: a name nothing answers to is made right there, GM only, and picked.
      await open(page, `/w/${world.slug}/p/${a.id}`)
      await page.getByRole('button', { name: '+ Relationship' }).click()
      const who = page.getByRole('combobox', { name: 'Who' })
      await who.fill('ZZ Wick Harrow')
      await expect(page.locator('.page-picker-list')).toContainText('Make “ZZ Wick Harrow” (GM only) as:')
      await page.locator('.page-picker-make').getByRole('button', { name: 'NPC' }).click()
      await expect(who).toHaveValue('ZZ Wick Harrow')
      made = (await page.evaluate(
        () =>
          new Promise<string | undefined>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const all = req.result.transaction('entities').objectStore('entities').getAll()
              all.onsuccess = () => resolve((all.result as { id: string; name: string }[]).find((e) => e.name === 'ZZ Wick Harrow')?.id)
            }
          }),
      ))!
      expect(made).toBeTruthy()
      expect(await getRecord(page, 'entities', made)).toMatchObject({ type: 'npc', visibility: 'gm' })
    } finally {
      await forget(page, [a.id, b.id, ...(made ? [made] : [])])
    }
  })

  laptop('merging a GM-only page into a visible one keeps its words in the GM notes and its ties from players, and Undo puts it all back (15f)', async ({ page, world }) => {
    const keep = blank(world.id, { name: 'ZZ Maren Keep', visibility: 'players', body: 'The one we keep.' })
    const gone = blank(world.id, { name: 'ZZ Maren Twin', body: 'She hides a key.', fields: [{ key: 'Age', value: '30' }] })
    const other = blank(world.id, { name: 'ZZ Other', visibility: 'players', body: 'They say [[ZZ Maren Twin]] walks at night.', relations: [{ id: 'zz-o', to: gone.id, kind: 'fears', known: true }] })
    // Filed inside the secret page: one players can read, one they can't.
    const seen = blank(world.id, { name: 'ZZ Seen Child', visibility: 'players', parentId: gone.id })
    const unseen = blank(world.id, { name: 'ZZ Unseen Child', parentId: gone.id, body: 'Ask [[ZZ Maren Twin]].' })
    await open(page, `/w/${world.slug}`)
    await putBack(page, 'entities', [[keep.id, keep], [gone.id, gone], [other.id, other], [seen.id, seen], [unseen.id, unseen]])
    try {
      await open(page, `/w/${world.slug}/p/${gone.id}`)
      await page.getByRole('button', { name: 'More' }).click()
      await page.getByRole('button', { name: 'Merge into another page…' }).click()
      const box = page.getByRole('dialog', { name: /Merge “ZZ Maren Twin”/ })
      await box.getByRole('combobox', { name: 'The page to keep' }).fill('ZZ Maren Keep')
      await box.locator('.page-picker-list button', { hasText: 'ZZ Maren Keep' }).click()
      await expect(box.locator('.merge-hide')).toContainText('GM notes')
      await box.getByRole('button', { name: 'Merge', exact: true }).click()
      await expect(page).toHaveURL(/zz-maren-keep/)
      await expect.poll(async () => await getRecord(page, 'entities', gone.id)).toBeUndefined()
      const kept = (await getRecord(page, 'entities', keep.id))!
      expect(kept.body).toBe('The one we keep.')
      expect(kept.gmNotes).toContain('She hides a key.')
      expect((kept.fields as { key: string; gm?: boolean }[]).find((f) => f.key === 'Age')?.gm).toBe(true)
      const tie = ((await getRecord(page, 'entities', other.id))!.relations as { to: string; known?: boolean }[])[0]
      expect(tie.to).toBe(keep.id)
      expect(tie.known).toBeUndefined()
      // Nothing players can read is pointed at the kept page: the secret name stays as plain words, is not
      // another name of the kept page, and a page they can see is not filed inside it. What only the GM reads follows.
      expect((await getRecord(page, 'entities', other.id))!.body).toBe('They say [[ZZ Maren Twin]] walks at night.')
      expect(kept.aliases ?? []).not.toContain('ZZ Maren Twin')
      expect((await getRecord(page, 'entities', seen.id))!.parentId).not.toBe(keep.id)
      expect((await getRecord(page, 'entities', unseen.id))!).toMatchObject({ parentId: keep.id, body: 'Ask [[ZZ Maren Keep]].' })
      // One Undo: the twin is back and the other page points at it again.
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', gone.id))?.name).toBe('ZZ Maren Twin')
      expect(((await getRecord(page, 'entities', other.id))!.relations as { to: string; known?: boolean }[])[0]).toMatchObject({ to: gone.id, known: true })
      expect((await getRecord(page, 'entities', keep.id))!.gmNotes).toBe('')
      expect((await getRecord(page, 'entities', seen.id))!.parentId).toBe(gone.id)
      expect((await getRecord(page, 'entities', unseen.id))!).toMatchObject({ parentId: gone.id, body: 'Ask [[ZZ Maren Twin]].' })
    } finally {
      await forget(page, [keep.id, gone.id, other.id, seen.id, unseen.id])
    }
  })

  laptop('a merge follows the name into the GM’s written campaign summary, and its Undo puts that back too, unless it was written again since', async ({ page, world }) => {
    const keep = blank(world.id, { name: 'ZZ Maren Keep', visibility: 'players' })
    const gone = blank(world.id, { name: 'ZZ Maren Twin', visibility: 'players' })
    await open(page, `/w/${world.slug}`)
    const worldWas = (await getRecord(page, 'worlds', world.id))! as Row & { gmScreen?: Record<string, unknown> }
    const written = async () => ((await getRecord(page, 'worlds', world.id))!.gmScreen as { campaignSummaries: Record<string, { text: string }> }).campaignSummaries['zz-camp'].text
    const write = (text: string) => putBack(page, 'worlds', [[world.id, { ...worldWas, gmScreen: { pages: [], rolls: [], ...worldWas.gmScreen, campaignSummaries: { 'zz-camp': { text, at: 1 } } } }]])
    const merge = async () => {
      await putBack(page, 'entities', [[keep.id, keep], [gone.id, gone]])
      await write('We met [[ZZ Maren Twin]].')
      await open(page, `/w/${world.slug}/p/${gone.id}`)
      await page.getByRole('button', { name: 'More' }).click()
      await page.getByRole('button', { name: 'Merge into another page…' }).click()
      const box = page.getByRole('dialog', { name: /Merge “ZZ Maren Twin”/ })
      await box.getByRole('combobox', { name: 'The page to keep' }).fill('ZZ Maren Keep')
      await box.locator('.page-picker-list button', { hasText: 'ZZ Maren Keep' }).click()
      await box.getByRole('button', { name: 'Merge', exact: true }).click()
      await expect.poll(written).toBe('We met [[ZZ Maren Keep]].')
      // (The merge notes how it left things only after the names are followed: its note is the sign that it has, and no GM writes before it.)
      await expect(page.locator('.undo-toast')).toContainText('is merged into')
    }
    const undo = async () => {
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', gone.id))?.name).toBe('ZZ Maren Twin')
    }
    try {
      await merge()
      await undo()
      await expect.poll(written).toBe('We met [[ZZ Maren Twin]].')
      // Written again between the merge and its Undo: the newer words stay.
      await merge()
      await write('Written since.')
      await undo()
      await page.waitForTimeout(500)
      expect(await written()).toBe('Written since.')
    } finally {
      await forget(page, [keep.id, gone.id])
      await putBack(page, 'worlds', [[world.id, worldWas]])
    }
  })

  laptop('a page’s History says what changed in words, and Files is a grid of tiles (15e, 15g)', async ({ page, world }) => {
    const p = blank(world.id, { name: 'ZZ History Page', body: '### Habits\nShe drinks tea.' })
    const v = { id: crypto.randomUUID(), entityId: p.id, worldId: world.id, at: Date.now() - 60_000, reason: 'edit', entity: { ...p, body: '### Habits\nShe drinks ale.' } }
    await open(page, `/w/${world.slug}`)
    await putBack(page, 'entities', [[p.id, p]])
    await putBack(page, 'history', [[v.id, v as unknown as Row]])
    try {
      await open(page, `/w/${world.slug}/p/${p.id}`)
      await page.getByRole('button', { name: 'More' }).click()
      // (exact: on a short window the sidebar's folded History area has a button named for it too)
      await page.getByRole('button', { name: 'History', exact: true }).click()
      const box = page.getByRole('dialog', { name: 'History of ZZ History Page' })
      await expect(box.locator('.history-changes')).toContainText('Description, under “Habits”')
      await expect(box.locator('.history-changes del')).toHaveText('ale.')
      await expect(box.locator('.history-changes ins')).toHaveText('tea.')
      await expect(box).not.toContainText('letters')
      await box.getByRole('button', { name: 'Look' }).click()
      await expect(box.locator('.history-look h3, .history-look h1, .history-look h2').filter({ hasText: 'Habits' })).toHaveCount(1)
      await expect(box.locator('.history-look')).not.toContainText('###')
      // Put back, it says so, and Undo takes that back too; a page hidden in between stays hidden (PAGES-38).
      await box.getByRole('button', { name: 'Restore', exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Put this version back' }).click()
      const note = page.locator('.undo-toast')
      await expect(note).toContainText('“ZZ History Page” is back as it was on')
      await expect(page.locator('main')).toContainText('She drinks ale.')
      await patchRecord(page, 'entities', p.id, { visibility: 'gm' })
      await note.getByRole('button', { name: 'Undo' }).click()
      await expect(page.locator('main')).toContainText('She drinks tea.')
      expect((await getRecord(page, 'entities', p.id))!.visibility).toBe('gm')
    } finally {
      await forget(page, [p.id])
    }

    await open(page, `/w/${world.slug}/assets`)
    const tiles = page.locator('.asset-tile')
    await expect(tiles.first()).toBeVisible()
    expect(await page.locator('.asset-card').count()).toBe(0)
    await tiles.first().locator('.asset-tile-open').click()
    await expect(page.getByRole('dialog').getByRole('textbox', { name: 'File name' })).toBeVisible()
  })
})

// The phone project runs only the files named in playwright.config.ts, so this one narrows a laptop's window instead.
const phone = test.extend({})
phone.describe('on a phone-wide window', () => {
  phone.skip(({ device }) => device !== 'laptop', 'once is enough')

  phone('a list’s tools fold behind one button, and the editor’s jump row scrolls away (15i)', async ({ page, world }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, `/w/${world.slug}/npcs`)
    const toggle = page.locator('.list-tools-toggle')
    await expect(toggle).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Tag' })).toBeHidden()
    await toggle.click()
    await expect(page.getByRole('combobox', { name: 'Tag' })).toBeVisible()

    const npc = world.dump.entities.find((e) => e.type === 'npc' && !e.template)!
    await open(page, `/w/${world.slug}/p/${npc.id}?edit=1`)
    await expect(page.locator('.edit-jumps')).toHaveCSS('position', 'static')
    const bar = page.locator('.pm-toolbar').first()
    await expect(bar).toBeVisible()
    expect((await bar.boundingBox())!.height).toBeLessThan(70)
  })
})
