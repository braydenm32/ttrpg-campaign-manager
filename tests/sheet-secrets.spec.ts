import { stripSecrets } from '../src/Markdown'
import { fromPdfFields } from '../src/sheets/parse'
import { expect, open, setView, test, type Page } from './fixtures'
import { CLOUD_ID, memberPayload, memberServer, MEMBER_WORLD } from './lib/member'
import { putBack } from './lib/records'

/**
 * The GM's secrets in an imported character sheet (review of build 1, B1), on a laptop. A GM's own export
 * holds everything, and an imported character starts visible to players: a Foundry secret passage, the
 * Keeper's notes and what an unidentified item really is come in as GM-only passages of the page's own
 * text (never in a line or a detail, which a server may send whole), the box says how many, and a player
 * importing their own file is shown none of them. Each sheet has words planted in it, looked for in what
 * is stored once the GM-only passages are out. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

interface Page_ {
  id: string
  worldId: string
  name: string
  visibility: string
  summary: string
  body: string
  fields: unknown[]
  [k: string]: unknown
}

const pages = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Page_[]>((done) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => {
          const q = r.result.transaction('entities').objectStore('entities').getAll()
          q.onsuccess = () => (r.result.close(), done(q.result))
        }
      }),
  )
/** The pages these sheets made, by what they start with. */
const ours = async (page: Page, worldId: string) => (await pages(page)).filter((e) => e.worldId === worldId && /^(Zz|Unidentified item)/.test(e.name))
const forget = async (page: Page, worldId: string) => putBack(page, 'entities', (await ours(page, worldId)).map((e) => [e.id, null] as [string, null]))
/** What today's live server sends of a page: the GM-only passages out of its text, and everything else whole. */
const sent = (rows: Page_[]) => JSON.stringify(rows.map((e) => ({ ...e, body: stripSecrets(e.body), gmNotes: '' })))

const secret = (words: string) => `<section class="secret" id="secret-x1"><p>${words}</p></section>`
const actor = (name: string, systemId: string, system: object, items: object[] = [], more: object = {}) => ({ name, type: 'character', _stats: { systemId }, system, items, ...more })

const dnd = (level = 3) =>
  actor(
    'Zzvarra',
    'dnd5e',
    {
      details: {
        biography: { value: `<p>A ranger of the fens.</p>${secret('Her brother is ZQ-VILLAIN.</p><p>:::</p><p>He waits at ZQ-HARBOUR.')}<p>She keeps bees.</p>` },
        // A secret with nothing round it, of short lines (they are no list).
        trait: secret('ZQ-TRAIT'),
      },
      abilities: { str: { value: 10 } },
    },
    [
      { name: 'Ranger', type: 'class', system: { levels: level } },
      { name: 'ZQ-Poisonous Cloak', type: 'equipment', system: { identified: false, quantity: 1, unidentified: { name: 'Zz fine cloak', description: '<p>A fine cloak.</p>' }, description: { value: '<p>ZQ-CURSED: the wearer dies.</p>' } } },
      { name: 'ZQ-Ring of Doom', type: 'equipment', system: { identified: false, description: { value: '<p>ZQ-DOOM</p>' } } },
      { name: 'ZQ-Rod of Rot', type: 'loot', system: { identified: false, unidentified: {}, description: { value: '<p>ZQ-ROT</p>' } } },
      { name: 'Zz longbow', type: 'weapon', system: { identified: true, unidentified: { name: 'Bow' }, description: { value: `<p>Yew.</p>${secret('ZQ-STRING will snap.')}` } } },
    ],
  )
const pf2 = actor(
  'Zzharsk',
  'pf2e',
  { details: { level: { value: 2 }, biography: { backstory: '<p>A dwarf. <span data-visibility="gm">ZQ-HALFGIANT</span></p>' } } },
  [
    { name: 'ZQ-Bag of Devouring', type: 'backpack', system: { quantity: 1, identification: { status: 'unidentified', unidentified: { name: 'Zz odd bag', data: { description: { value: '<p>Smells of lunch.</p>' } } } }, description: { value: '<p>ZQ-DEVOURS</p>' } } },
    { name: 'ZQ-Cursed Idol', type: 'treasure', system: { quantity: 2, identification: { status: 'unidentified', unidentified: { name: 'Small idol' } }, description: { value: '' } } },
  ],
)
/** Backstory its player keeps from the others on Foundry's own sheet. */
const pf2Kept = actor('Zzmerisiel', 'pf2e', { details: { level: { value: 1 }, biography: { visibility: { backstory: false }, backstory: '<p>Stole the ZQ-RUBY.</p>' } } })
const coc = actor('Zzharvey', 'CoC7', { characteristics: { str: { value: 50 } }, attribs: { san: { value: 60 } }, description: { keeper: '<p>Replaced by a ZQ-DEEPONE in scene 3.</p>' } })
/** Any other system (Pathfinder 1e keeps an unidentified item's words in its description). */
const pf1 = actor('Zzseelah', 'pf1', { details: { biography: { value: `<p>A paladin.</p>${secret('ZQ-FALLEN')}` } } }, [
  { name: 'ZQ-Holy Avenger', type: 'weapon', system: { identified: false, unidentified: { name: 'Zz old sword' }, description: { value: '<p>ZQ-AVENGER</p>', unidentified: '<p>Rusty.</p>' } } },
])
const FG = `<?xml version="1.0" encoding="utf-8"?><root version="4.4"><character><name type="string">Zzfarrow</name><race type="string">Elf</race><inventorylist>
<id-00001><carried type="number">1</carried><count type="number">1</count><isidentified type="number">0</isidentified><name type="string">ZQ-Wand of Wasps</name><nonid_name type="string">Zz plain wand</nonid_name><nonidentified type="string">It hums.</nonidentified><description type="formattedtext"><p>ZQ-WASPS</p></description></id-00001>
<id-00002><carried type="number">1</carried><count type="number">1</count><isidentified type="number">1</isidentified><name type="string">Zz rope</name><nonid_name type="string">Cord</nonid_name></id-00002>
</inventorylist></character></root>`
/** What Claude gives back for a pasted sheet, with what the sheet marks as the GM's own. */
const pasted = { name: 'Zzpasted', summary: 'Bard', fields: [{ key: 'Class', value: 'Bard' }], body: '### Backstory\n\nSings.', secret: 'ZQ-SPY for the crown.' }

/** Reads a sheet in the box, up to the look at what was found. */
async function read(page: Page, slug: string, text: string) {
  await open(page, `/w/${slug}/type/pc`)
  await page.getByRole('button', { name: 'Import a character sheet' }).click()
  const box = page.getByRole('dialog', { name: 'Import a character sheet' })
  await box.locator('textarea').fill(text)
  await box.getByRole('button', { name: 'Read it' }).click()
  await expect(box.getByRole('button', { name: /^(Add|Update) the character$/ })).toBeVisible()
  return box
}

test('a sheet’s secret passages, the Keeper’s notes and what an unidentified item is come in GM only, whatever tool it came from (B1)', async ({ page, world }) => {
  test.setTimeout(180_000)
  const cases: { sheet: string; name: string; count: number; keeps: string[]; players: string[] }[] = [
    { sheet: JSON.stringify(dnd()), name: 'Zzvarra', count: 6, keeps: ['ZQ-VILLAIN', 'ZQ-HARBOUR', 'ZQ-TRAIT', 'ZQ-Poisonous Cloak', 'ZQ-CURSED', 'ZQ-Ring of Doom', 'ZQ-DOOM', 'ZQ-Rod of Rot', 'ZQ-ROT', 'ZQ-STRING'], players: ['A ranger of the fens.', 'She keeps bees.', 'Zz fine cloak', 'A fine cloak.', 'Unidentified item', 'Zz longbow', 'Yew.'] },
    { sheet: JSON.stringify(pf2), name: 'Zzharsk', count: 3, keeps: ['ZQ-HALFGIANT', 'ZQ-Bag of Devouring', 'ZQ-DEVOURS', 'ZQ-Cursed Idol'], players: ['A dwarf.', 'Zz odd bag', 'Smells of lunch.', 'Small idol (2)'] },
    { sheet: JSON.stringify(pf2Kept), name: 'Zzmerisiel', count: 1, keeps: ['ZQ-RUBY'], players: [] },
    { sheet: JSON.stringify(coc), name: 'Zzharvey', count: 1, keeps: ['ZQ-DEEPONE'], players: ['60'] },
    { sheet: JSON.stringify(pf1), name: 'Zzseelah', count: 2, keeps: ['ZQ-FALLEN', 'ZQ-Holy Avenger', 'ZQ-AVENGER'], players: ['A paladin.', 'Zz old sword', 'Rusty.'] },
    { sheet: FG, name: 'Zzfarrow', count: 1, keeps: ['ZQ-Wand of Wasps', 'ZQ-WASPS'], players: ['Zz plain wand', 'It hums.', 'Zz rope'] },
    { sheet: JSON.stringify(pasted), name: 'Zzpasted', count: 1, keeps: ['ZQ-SPY'], players: ['Sings.'] },
  ]
  try {
    for (const c of cases) {
      const box = await read(page, world.slug, c.sheet)
      await expect(box.getByLabel('Can players see it?')).toBeChecked()
      await expect(box.locator('.sheet-secrets')).toContainText(c.count === 1 ? '1 thing in this sheet is for you alone' : `${c.count} things in this sheet are for you alone`)
      // Nothing secret in the line, the details or the list of gear either: only in the sheet's own words.
      expect(await box.locator('.sheet-fields').allInnerTexts().then((t) => t.join())).not.toContain('ZQ-')
      await box.getByRole('button', { name: 'Add the character' }).click()
      await expect(page.getByRole('heading', { level: 1, name: c.name })).toBeVisible()
      const rows = await ours(page, world.id)
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.every((e) => e.visibility === 'players'), c.name).toBe(true)
      const out = sent(rows)
      expect(out, c.name).not.toContain('ZQ-')
      for (const words of c.players) expect(out, c.name).toContain(words)
      // Nothing is lost: the GM has it all.
      for (const words of c.keeps) expect(JSON.stringify(rows), c.name).toContain(words)
      await forget(page, world.id)
    }
  } finally {
    await forget(page, world.id)
  }
})

test('“Update from sheet” on a page players see keeps its secrets GM only too, and a player’s screen has none of them (B1)', async ({ page, world }) => {
  try {
    await read(page, world.slug, JSON.stringify(actor('Zzvarra', 'dnd5e', { details: { biography: { value: '<p>A ranger.</p>' } } }))).then((box) => box.getByRole('button', { name: 'Add the character' }).click())
    await expect(page.getByRole('heading', { level: 1, name: 'Zzvarra' })).toBeVisible()
    const box = await read(page, world.slug, JSON.stringify(dnd(4)))
    await expect(box.getByLabel('Put it on').locator('option:checked')).toHaveText('Update Zzvarra')
    await expect(box.locator('.sheet-secrets')).toContainText('6 things')
    await box.getByRole('button', { name: 'Update the character' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Zzvarra' })).toBeVisible()
    const rows = await ours(page, world.id)
    expect(rows.filter((e) => e.name === 'Zzvarra')).toHaveLength(1)
    expect(sent(rows)).not.toContain('ZQ-')
    expect(JSON.stringify(rows)).toContain('ZQ-VILLAIN')
    // Two things nobody has named are one line of two, with both secrets kept.
    const two = rows.find((e) => e.name === 'Unidentified item')!
    expect(two.quantity).toBe(2)
    for (const words of ['ZQ-DOOM', 'ZQ-ROT']) expect(two.body).toContain(words)

    await setView(page, world, 'player')
    for (const slug of ['zzvarra', 'zz-fine-cloak', 'unidentified-item', 'zz-longbow']) {
      await open(page, `/w/${world.slug}/p/${slug}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Zz|Unidentified/)
      await expect(page.locator('body')).not.toContainText('ZQ-')
    }
  } finally {
    await setView(page, world, 'gm')
    await open(page, '/')
    await forget(page, world.id)
  }
})

test('a sheet with nothing secret says nothing of the kind; a PDF’s “GM Notes” box is the GM’s (B1)', async ({ page, world }) => {
  const box = await read(page, world.slug, JSON.stringify(actor('Zzplain', 'dnd5e', { details: { biography: { value: '<p>A ranger.</p>' } } })))
  await expect(box.locator('.sheet-secrets')).toHaveCount(0)
  await box.getByRole('button', { name: 'Back' }).click()

  const pdf = fromPdfFields(
    [
      { name: 'CharacterName', value: 'Zzpdf' },
      { name: 'GM Notes', value: 'ZQ-PDF' },
      { name: 'Page2.KeeperNotes', value: 'ZQ-KEEPER' },
      { name: 'Vehicle', value: 'A cart' },
    ],
    'sheet.pdf',
  )
  expect(pdf.body).toContain('ZQ-PDF')
  expect(stripSecrets(pdf.body)).not.toContain('ZQ-')
  expect(stripSecrets(pdf.body)).toContain('A cart')
})

test('a player importing their own file is shown none of the GM’s secrets in it, and none go in what they save (B1)', async ({ page }) => {
  const server = await memberServer(page)
  server.answers.member_world = () => ({ body: memberPayload([{ id: 'pc1', type: 'pc', name: 'Zzvarra', campaignId: 'c1', summary: 'Ranger' }], 'pc1') })
  try {
    await open(page, `/w/${CLOUD_ID}/p/zzvarra`)
    await page.getByRole('button', { name: 'Edit my character' }).first().click()
    await page.getByRole('button', { name: 'Fill in from a character sheet' }).click()
    const box = page.getByRole('dialog', { name: 'Import a sheet for Zzvarra' })
    await box.locator('textarea').fill(JSON.stringify(dnd()))
    await box.getByRole('button', { name: 'Read it' }).click()
    await expect(box.locator('.sheet-secrets')).toContainText('left out')
    expect(await box.evaluate((el) => el.textContent)).toContain('She keeps bees.')
    expect(await box.evaluate((el) => el.textContent)).not.toContain('ZQ-')
    await box.getByRole('button', { name: 'Put it in my editor' }).click()
    const editor = page.getByRole('dialog', { name: 'Edit Zzvarra' })
    await expect(editor.locator('textarea').last()).toHaveValue(/She keeps bees/)
    for (const t of await editor.locator('textarea, input').all()) expect(await t.inputValue()).not.toContain('ZQ-')
  } finally {
    await page.goto('/')
    await page.evaluate(
      (id) =>
        new Promise<void>((done) => {
          for (const k of Object.keys(localStorage)) if (k.includes(id) || /codex\.room|atlas\.welcome|^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k)
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const t = r.result.transaction(['worlds', 'entities', 'campaigns'], 'readwrite')
            t.objectStore('worlds').delete(id)
            for (const s of ['entities', 'campaigns']) {
              const all = t.objectStore(s).getAll()
              all.onsuccess = () => all.result.filter((x: { worldId: string }) => x.worldId === id).forEach((x: { id: string }) => t.objectStore(s).delete(x.id))
            }
            t.oncomplete = () => (r.result.close(), done())
          }
        }),
      MEMBER_WORLD,
    )
  }
})
