import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib'
import { expect, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'

/**
 * Look it up and the newer character sheet readers, on a laptop. The tests never reach the real
 * sites (nothing leaves the machine), so each answers for Open5e or the wiki itself, the way those
 * sites answer. Each test removes the pages it made.
 */

type Stored = {
  id: string
  worldId?: string
  name?: string
  type?: string
  body?: string
  fields?: { key: string; value: string }[]
  customType?: string
}

function rows(page: Page, table: string) {
  return page.evaluate(
    (table) =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(table, 'readonly').objectStore(table).getAll()
          all.onsuccess = () => resolve(all.result as Stored[])
          all.onerror = () => reject(all.error)
        }
      }),
    table,
  )
}
const made = async (page: Page, worldId: string, before: Set<string>, name: string) =>
  (await rows(page, 'entities')).filter((e) => e.worldId === worldId && !before.has(e.id) && e.name === name)
/** The pages there are now, so a test removes only the ones it made (never an example page that shares a name). */
const pagesNow = async (page: Page) => new Set((await rows(page, 'entities')).map((e) => e.id))
const forget = async (page: Page, worldId: string, before: Set<string>) => {
  const ids = (await rows(page, 'entities')).filter((e) => e.worldId === worldId && !before.has(e.id)).map((e) => e.id)
  if (ids.length)
    await putBack(
      page,
      'entities',
      ids.map((id): [string, null] => [id, null]),
    )
}

const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify(body),
})

test('Look it up finds a spell in the D&D SRD and keeps it as a page with its credit', async ({ page, world }) => {
  const asked: string[] = []
  await page.route('https://api.open5e.com/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.pathname + url.search)
    if (url.pathname === '/v2/spells/')
      return route.fulfill(
        json({
          count: 2,
          results: [
            {
              key: 'srd-2024_fireball',
              name: 'Fireball',
              document: {
                key: 'srd-2024',
                name: 'System Reference Document 5.2',
              },
              desc: 'A bright streak flashes from you to a point you choose within range and then blossoms into an explosion of flame.',
              higher_level: 'The damage increases by 1d6 for each spell slot level above 3.',
              level: 3,
              school: { name: 'Evocation', key: 'evocation' },
              range_text: '150 feet',
              concentration: false,
              classes: [{ name: 'Sorcerer' }, { name: 'Wizard' }],
            },
            // Another book's spell, which this source leaves out.
            {
              key: 'other_fireball',
              name: 'Fireball of Elsewhere',
              document: { key: 'tob' },
              desc: 'Not this one.',
            },
          ],
        }),
      )
    if (url.pathname === '/v2/rules/') return route.fulfill({ status: 404, body: '' })
    return route.fulfill(json({ count: 0, results: [] }))
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  try {
    await expect(page.getByRole('heading', { name: 'Look it up', level: 1 })).toBeVisible()
    // The example world plays no one game, so it starts on the 2024 rules.
    await expect(page.getByRole('combobox', { name: 'Game' })).toHaveValue('D&D 5e (2024)')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('fireball')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    const results = page.getByRole('list', { name: 'Results' })
    await expect(results.getByRole('button', { name: 'Fireball', exact: true })).toBeVisible()
    await expect(results).not.toContainText('Elsewhere')
    expect(asked.some((a) => a.startsWith('/v2/spells/') && a.includes('document__key__in=srd-2024'))).toBe(true)

    await results.getByRole('button', { name: 'Fireball', exact: true }).click()
    await expect(page.locator('.lookup-result')).toContainText('blossoms into an explosion')
    await expect(page.locator('.lookup-result')).toContainText('System Reference Document 5.2')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Fireball', level: 1 })).toBeVisible()
    const [spell] = await made(page, world.id, before, 'Fireball')
    expect(spell.type).toBe('lore')
    expect(spell.body).toContain('### At higher levels')
    expect(spell.body).toContain('Creative Commons Attribution 4.0')
    expect(spell.fields).toEqual(
      expect.arrayContaining([
        { key: 'Level', value: '3' },
        { key: 'School', value: 'Evocation' },
        { key: 'Classes', value: 'Sorcerer, Wizard' },
      ]),
    )
  } finally {
    await forget(page, world.id, before)
  }
})

test('Look it up keeps a monster as a stat block, and finds conditions and classes the way Open5e keeps them', async ({ page, world }) => {
  const asked: string[] = []
  const goblin = {
    key: 'srd_goblin',
    name: 'Goblin',
    document: { key: 'srd-2014', name: 'System Reference Document 5.1' },
    type: { name: 'Humanoid', key: 'humanoid' },
    size: { name: 'Small', key: 'small' },
    challenge_rating: 0.25,
    proficiency_bonus: null,
    speed: { walk: 30, unit: 'feet' },
    // Open5e's sums for every way of moving, which a stat block never shows.
    speed_all: { unit: 'feet', walk: 30, crawl: 15, hover: false, fly: 0, burrow: 0, climb: 15, swim: 15 },
    alignment: 'neutral evil',
    languages: { as_string: 'Common, Goblin', data: [{ name: 'Common', key: 'common' }] },
    armor_class: 15,
    armor_detail: 'leather armor, shield',
    hit_points: 7,
    hit_dice: '2d6',
    experience_points: 50,
    ability_scores: { strength: 8, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 8, charisma: 8 },
    modifiers: { strength: -1, dexterity: 2, constitution: 0, intelligence: 0, wisdom: -1, charisma: -1 },
    initiative_bonus: 2,
    saving_throws: {},
    saving_throws_all: { strength: -1, dexterity: 2, constitution: 0, intelligence: 0, wisdom: -1, charisma: -1 },
    skill_bonuses: { stealth: 6 },
    passive_perception: 9,
    resistances_and_immunities: { damage_immunities_display: '', damage_resistances_display: '' },
    normal_sight_range: 10560,
    darkvision_range: 60,
    blindsight_range: null,
    actions: [
      { name: 'Shortbow', desc: 'Ranged Weapon Attack: +4 to hit, range 80/320 ft.', action_type: 'ACTION', order_in_statblock: 1 },
      { name: 'Scimitar', desc: 'Melee Weapon Attack: +4 to hit, reach 5 ft.', action_type: 'ACTION', order_in_statblock: 0 },
      { name: 'Sneaky Breath', desc: 'A puff of smoke.', action_type: 'ACTION', order_in_statblock: 2, usage_limits: { type: 'RECHARGE_ON_ROLL', param: 5 } },
    ],
    traits: [{ name: 'Nimble Escape', desc: 'The goblin can take the Disengage or Hide action as a bonus action.' }],
    environments: [{ name: 'Caves' }, { name: 'Forest or Jungle' }],
  }
  await page.route('https://api.open5e.com/**', (route) => {
    const url = new URL(route.request().url())
    asked.push(url.pathname + url.search)
    const q = url.searchParams.get('name__icontains') ?? ''
    if (url.pathname === '/v2/creatures/' && q === 'goblin') return route.fulfill(json({ count: 1, results: [goblin] }))
    if (url.pathname === '/v2/conditions/')
      // Kept once for every book, in "core", whatever the name asked: each book's words are under descriptions.
      return route.fulfill(
        json({
          count: 2,
          results: [
            { key: 'a5e-ag_bloodied', name: 'Bloodied', document: 'a5e-ag', descriptions: [{ desc: 'Half its hit points.', document: 'a5e-ag' }] },
            {
              key: 'grappled',
              name: 'Grappled',
              document: 'core',
              descriptions: [
                { desc: 'Level Up words.', document: 'a5e-ag' },
                { desc: 'A grappled creature’s speed becomes 0.', document: 'srd-2014' },
              ],
            },
          ],
        }),
      )
    if (url.pathname === '/v2/classes/')
      // Every class comes whatever the name, so only names are asked for.
      return route.fulfill(
        json({
          count: 2,
          results: [
            { key: 'srd_bard', name: 'Bard', subclass_of: null },
            { key: 'srd_wizard', name: 'Wizard', subclass_of: null },
            { key: 'srd_evoker', name: 'School of Evocation', subclass_of: { name: 'Wizard', key: 'srd_wizard' } },
          ],
        }),
      )
    if (url.pathname === '/v2/classes/srd_wizard/')
      return route.fulfill(
        json({
          key: 'srd_wizard',
          name: 'Wizard',
          desc: '',
          hit_points: { hit_dice: 'D6', hit_points_at_1st_level: '6 + your Constitution modifier' },
          saving_throws: [{ name: 'Intelligence' }, { name: 'Wisdom' }],
          caster_type: 'FULL',
          features: [
            { name: 'Spell Mastery', desc: 'Cast two spells at will.', feature_type: 'CLASS_LEVEL_FEATURE', gained_at: [{ level: 18 }] },
            { name: 'Arcane Recovery', desc: 'Regain spell slots on a short rest.', feature_type: 'CLASS_LEVEL_FEATURE', gained_at: [{ level: 1 }] },
            { name: 'Cantrips', desc: '[Column data]', feature_type: 'CLASS_TABLE_DATA', gained_at: [] },
          ],
        }),
      )
    return route.fulfill(json({ count: 0, results: [] }))
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  const lookFor = async (words: string) => {
    await page.getByRole('searchbox', { name: 'Look up' }).fill(words)
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
  }
  try {
    await page.getByRole('combobox', { name: 'Game' }).selectOption('D&D 5e (2014)')
    await lookFor('goblin')
    const results = page.getByRole('list', { name: 'Results' })
    await expect(results).toContainText('Small Humanoid, CR 1/4')
    await results.getByRole('button', { name: 'Goblin', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result).toContainText('Nimble Escape')
    for (const junk of ['10560', 'Climb', 'As string', '0.25']) await expect(result).not.toContainText(junk)
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Goblin', level: 1 })).toBeVisible()
    const [made1] = await made(page, world.id, before, 'Goblin')
    expect(made1.type).toBe('npc')
    // Named as the NPC sheet names them, so the combat list reads AC and HP.
    expect(made1.fields).toEqual(
      expect.arrayContaining([
        { key: 'AC', value: '15 (leather armor, shield)' },
        { key: 'HP', value: '7 (2d6)' },
        { key: 'Speed', value: '30 ft.' },
        { key: 'Dex', value: '14 (+2)' },
        { key: 'Skills', value: 'Stealth +6' },
        { key: 'Senses', value: 'darkvision 60 ft.' },
        { key: 'Passive Perception', value: '9' },
        { key: 'Languages', value: 'Common, Goblin' },
        { key: 'CR', value: '1/4' },
      ]),
    )
    expect(made1.fields!.some((f) => f.key === 'Saving throws')).toBe(false)
    // Actions in the stat block's order, with their recharge.
    expect(made1.body!.indexOf('**Scimitar.**')).toBeLessThan(made1.body!.indexOf('**Shortbow.**'))
    expect(made1.body).toContain('**Sneaky Breath (Recharge 5–6).**')

    await open(page, `/w/${world.slug}/lookup`)
    await lookFor('grappled')
    await expect(results.getByRole('button', { name: 'Grappled', exact: true })).toBeVisible()
    await expect(results).not.toContainText('Bloodied')
    await results.getByRole('button', { name: 'Grappled', exact: true }).click()
    await expect(result).toContainText('speed becomes 0')
    await expect(result).not.toContainText('Level Up words')

    await page.getByRole('button', { name: /Back to the results/ }).click()
    await lookFor('wizard')
    await expect(results.getByRole('button', { name: 'Wizard', exact: true })).toBeVisible()
    await expect(results).not.toContainText('Bard')
    expect(asked.some((a) => a.startsWith('/v2/classes/?') && a.includes('fields=key'))).toBe(true)
    await results.getByRole('button', { name: 'Wizard', exact: true }).click()
    await expect(result).toContainText('Arcane Recovery (level 1)')
    await expect(result).not.toContainText('Column data')
    expect(asked.some((a) => a.startsWith('/v2/classes/srd_wizard/'))).toBe(true)
  } finally {
    await forget(page, world.id, before)
  }
})

test('Look it up reads a wiki article, its infobox and licence, and says when a site can’t be reached', async ({ page, world }) => {
  await page.route('https://forgottenrealms.fandom.com/api.php**', (route) => {
    const p = new URL(route.request().url()).searchParams
    expect(p.get('origin')).toBe('*')
    if (p.get('meta') === 'siteinfo')
      return route.fulfill(
        json({
          query: {
            general: {
              server: 'https://forgottenrealms.fandom.com',
              articlepath: '/wiki/$1',
            },
            rightsinfo: {
              url: 'https://www.fandom.com/licensing',
              text: 'CC-BY-SA',
            },
          },
        }),
      )
    if (p.get('generator') === 'search')
      return route.fulfill(
        json({
          // Fandom sends the results in any order with their place in `index`, and its own line about each.
          query: {
            pages: [
              { index: 2, title: 'Phandalin Chapel', pageprops: { fandomdescription: 'This article is about the chapel.\nA shrine to Tymora in Phandalin.[3]' } },
              { index: 1, title: 'Phandalin', pageprops: { fandomdescription: 'A town on the Triboar Trail.[1][note 2]' } },
            ],
          },
        }),
      )
    if (p.get('action') === 'parse')
      return route.fulfill(
        json({
          parse: {
            title: 'Phandalin',
            displaytitle: 'Phandalin',
            text: `<div class="mw-parser-output"><aside class="portable-infobox"><div class="pi-data"><h3 class="pi-data-label">Region</h3><div class="pi-data-value">Sword Coast North</div></div><div class="pi-data"><h3 class="pi-data-label">Population</h3><div class="pi-data-value">500<sup class="reference">[1]</sup></div></div><div class="pi-data"><h3 class="pi-data-label">Demonym</h3><div class="pi-data-value">Phandalinite,<br>Phandaliner</div></div></aside><p><b>Phandalin</b> (pronounced FAN-da-lin)\u2060 was a frontier town in the foothills of the Sword Mountains.<sup class="reference">[2]</sup></p><span class="error mw-ext-cite-error">Cite error: tags exist for a group named "note"</span><table><tr><td>a table</td></tr></table><div class="mw-heading mw-heading2"><h2>History</h2></div><p>It was rebuilt by settlers.</p><div class="mw-heading mw-heading2"><h2>References</h2></div><ol><li>A book</li></ol></div>`,
          },
        }),
      )
    return route.fulfill(json({}))
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  try {
    await page.getByRole('combobox', { name: 'Game' }).selectOption('D&D 5e (2014)')
    await page.getByRole('group', { name: 'Where to look' }).getByRole('button', { name: 'Forgotten Realms Wiki' }).click()
    // The rules this game keeps behind a login are a link to the site, never copied.
    await expect(page.locator('.lookup-links').getByRole('link', { name: /D&D Beyond/ })).toHaveAttribute('target', '_blank')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('phandalin')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    const found = page.getByRole('list', { name: 'Results' })
    await expect(found).toContainText('A town on the Triboar Trail.')
    await expect(found).not.toContainText('[1]')
    // Best first, and the "This article is about…" line skipped.
    await expect(found.getByRole('listitem').first()).toContainText('Phandalin')
    await expect(found.getByRole('listitem').nth(1)).toContainText('A shrine to Tymora in Phandalin.')
    await page.getByRole('button', { name: 'Phandalin', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result).toContainText('frontier town in the foothills')
    await expect(result).toContainText('Sword Coast North')
    await expect(result).not.toContainText('a table')
    await expect(result).not.toContainText('A book')
    await expect(result).not.toContainText('Cite error')
    await expect(result.getByRole('link', { name: 'CC-BY-SA' })).toHaveAttribute('href', 'https://www.fandom.com/licensing')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Phandalin', level: 1 })).toBeVisible()
    const [town] = await made(page, world.id, before, 'Phandalin')
    // An infobox with a region and a population makes it a place.
    expect(town.type).toBe('location')
    expect(town.fields).toEqual([
      { key: 'Region', value: 'Sword Coast North' },
      { key: 'Population', value: '500' },
      // A comma and a line break between two names make one comma, never two.
      { key: 'Demonym', value: 'Phandalinite, Phandaliner' },
    ])
    expect(town.body).toContain('(pronounced FAN-da-lin) was')
    expect(town.body).toContain('https://forgottenrealms.fandom.com/wiki/Phandalin')

    // A wiki that can't be reached says so plainly (this test answers for no other site).
    await open(page, `/w/${world.slug}/lookup`)
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Cyberpunk RED')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('arasaka')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await expect(page.getByText('Couldn’t reach Cyberpunk Wiki.')).toBeVisible()
    // A game whose rules the app doesn't keep only offers links, which carry the word typed.
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Shadowdark')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('ambush drake')
    await expect(page.locator('.lookup-links')).toContainText('We don’t keep this game’s rules in the app')
    await expect(page.locator('.lookup-links').getByRole('link').first()).toHaveAttribute('href', /ambush/)
  } finally {
    await forget(page, world.id, before)
  }
})

test('character sheets from Hero Lab, Fantasy Grounds and Shadowdarklings come in', async ({ page, world }) => {
  const heroLab = (name: string) =>
    `<character name="${name}" role="pc"><race racetext="Half-Elf"/><alignment name="Neutral Good"/><classes level="5" summary="Bard 5"><class name="Bard" level="5"/></classes><attributes><attribute name="Strength"><attrvalue modified="10"/><attrbonus text="+0"/></attribute><attribute name="Charisma"><attrvalue modified="18"/><attrbonus text="+4"/></attribute></attributes><health hitpoints="33"/><armorclass ac="15"/><feats><feat name="Lingering Performance"><description>Songs last longer.</description></feat></feats><gear><item name="Lute" quantity="1"/></gear><melee><weapon name="Rapier" quantity="1"/></melee></character>`
  const portfolio = `<?xml version="1.0"?><document signature="Hero Lab Statblock"><public>${heroLab('Sheet Test Lyra')}</public></document>`
  const fg = `<?xml version="1.0" encoding="utf-8"?><root version="4.1"><character><name type="string">Sheet Test Brom</name><race type="string">Dwarf</race><classes><id-00001><name type="string">Fighter</name><level type="number">3</level></id-00001></classes><abilities><strength><score type="number">16</score><bonus type="number">3</bonus></strength></abilities><hp><total type="number">28</total></hp><defenses><ac><total type="number">18</total></ac></defenses><inventorylist><id-00001><name type="string">Warhammer</name><count type="number">1</count><carried type="number">2</carried></id-00001><id-00002><name type="string">Spare boots</name><count type="number">1</count><carried type="number">0</carried></id-00002></inventorylist></character></root>`
  const sd = {
    name: 'Sheet Test Wren',
    ancestry: 'Halfling',
    class: 'Thief',
    level: 2,
    title: 'Footpad',
    alignment: 'Neutral',
    stats: { STR: 8, DEX: 16, CON: 12, INT: 10, WIS: 11, CHA: 13 },
    maxHitPoints: 7,
    armorClass: 14,
    gear: [{ name: 'Thieves’ tools', quantity: 1 }],
    bonuses: [{ name: 'Backstab' }],
    goldRemaining: 12,
  }
  const importFile = async (name: string, mimeType: string, body: string) => {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await page.getByRole('button', { name: 'Import character sheet' }).click()
    await page.locator('.sheet-way input[type=file]').setInputFiles({ name, mimeType, buffer: Buffer.from(body) })
  }
  await open(page, `/w/${world.slug}/settings?tab=data`)
  const before = await pagesNow(page)
  try {
    await importFile('lyra.xml', 'application/xml', portfolio)
    await expect(page.getByText('from Hero Lab')).toBeVisible()
    // The level has a line of its own, so the class is the class alone (FIRSTRUN-27).
    await expect(page.locator('.sheet-fields > div', { has: page.locator('dt', { hasText: 'Class' }) }).locator('dd')).toHaveText('Bard')
    await expect(page.locator('.sheet-fields')).toContainText('18 (+4)')
    await page.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { name: 'Sheet Test Lyra', level: 1 })).toBeVisible()

    await importFile('brom.xml', 'text/xml', fg)
    await expect(page.getByText('from Fantasy Grounds')).toBeVisible()
    await expect(page.locator('.sheet-fields')).toContainText('16 (+3)')
    await page.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { name: 'Sheet Test Brom', level: 1 })).toBeVisible()

    await importFile('wren.json', 'application/json', JSON.stringify(sd))
    await expect(page.getByText('from Shadowdarklings')).toBeVisible()
    await page.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { name: 'Sheet Test Wren', level: 1 })).toBeVisible()

    const pages = (await rows(page, 'entities')).filter((e) => e.worldId === world.id && !before.has(e.id))
    const lyra = pages.find((e) => e.name === 'Sheet Test Lyra')!
    expect(lyra.fields).toEqual(
      expect.arrayContaining([
        { key: 'HP', value: '33' },
        { key: 'AC', value: '15' },
      ]),
    )
    expect(lyra.body).toContain('Lingering Performance')
    // Gear comes in as item pages; Fantasy Grounds' "not carried" things stay at home.
    expect(pages.map((e) => e.name)).toEqual(expect.arrayContaining(['Lute', 'Rapier', 'Warhammer', 'Thieves’ tools']))
    expect(pages.some((e) => e.name === 'Spare boots')).toBe(false)
  } finally {
    await forget(page, world.id, before)
  }
})

/**
 * A PDF made the way D&D Beyond makes its sheets now: the boxes sit on the page but aren't listed in
 * the PDF's form, and long text is written as hex broken over lines.
 */
async function beyondPdf(boxes: [string, string][]) {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const hex = (text: string) => {
    const units = [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
    const all = `FEFF${units}`.toUpperCase()
    // A line break after an odd number of hex digits, as D&D Beyond writes them.
    return PDFHexString.of(`${all.slice(0, 101)}\n${all.slice(101)}`)
  }
  const refs = boxes.map(([name, value]) =>
    doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        FT: 'Tx',
        Rect: [0, 0, 10, 10],
        T: PDFString.of(name),
        V: value.length > 30 ? hex(value) : PDFString.of(value),
      }),
    ),
  )
  page.node.set(PDFName.of('Annots'), doc.context.obj(refs))
  return Buffer.from(await doc.save())
}

test('a D&D Beyond PDF, whose boxes aren’t in the PDF’s form, comes in whole', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=data`)
  const before = await pagesNow(page)
  const pdf = await beyondPdf([
    ['CharacterName', 'Sheet Test Vhorand'],
    ['CLASS  LEVEL', 'Paladin 7'],
    ['RACE', 'Mountain Dwarf'],
    ['STR', '20'],
    ['STRmod', '+5'],
    ['ST Strength', '+9'],
    ['AthleticsProf', 'P'],
    ['Athletics', '+8'],
    ['AthleticsMod', 'STR'],
    ['Wpn Name', 'Maul'],
    ['Wpn1 AtkBonus', '+8'],
    ['Wpn1 Damage', '2d6+5 Bludgeoning'],
    ['FeaturesTraits1', '=== PALADIN FEATURES ===\nLay On Hands. You have a pool of healing power that replenishes when you'],
    ['FeaturesTraits2', 'finish a Long Rest.'],
    ['Eq Name0', 'Sheet Test Tower Shield'],
    ['Eq Qty0', '1'],
    ['Eq Weight0', '6 lb.'],
    ['spellHeader0', '=== 1st LEVEL ==='],
    ['spellName0', 'Bless'],
    ['spellSource0', 'Paladin'],
    ['GP', '233'],
    ['CharacterName2', 'Sheet Test Vhorand'],
  ])
  try {
    await page.getByRole('button', { name: 'Import character sheet' }).click()
    await page.locator('.sheet-way input[type=file]').setInputFiles({
      name: 'player_161676672.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    })
    await expect(page.getByText('from PDF sheet')).toBeVisible()
    await expect(page.locator('.sheet-fields')).toContainText('20 (+5)')
    await page.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { name: 'Sheet Test Vhorand', level: 1 })).toBeVisible()
    const made = (await rows(page, 'entities')).filter((e) => e.worldId === world.id && !before.has(e.id))
    const pc = made.find((e) => e.name === 'Sheet Test Vhorand')!
    expect(pc.fields).toEqual(
      expect.arrayContaining([
        { key: 'Str', value: '20 (+5)' },
        { key: 'Saves', value: 'Str +9' },
        { key: 'Species', value: 'Mountain Dwarf' },
      ]),
    )
    expect(pc.body).toContain('pool of healing power that replenishes when you finish a Long Rest.')
    expect(pc.body).toContain('Athletics +8 (proficient)')
    expect(pc.body).toContain('**Maul** +8 to hit, 2d6+5 Bludgeoning')
    expect(pc.body).toContain('**1st level:** Bless')
    expect(pc.body).not.toContain('Eq Weight')
    expect(made.map((e) => e.name)).toContain('Sheet Test Tower Shield')
  } finally {
    await forget(page, world.id, before)
  }
})

test('the Daggerheart rules come with the app: found, read and kept without asking another site', async ({ page, world }) => {
  const elsewhere: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) elsewhere.push(r.url())
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  try {
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Daggerheart')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('acid burrower')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    const results = page.getByRole('list', { name: 'Results' })
    await expect(results.getByRole('button', { name: 'Acid Burrower', exact: true })).toBeVisible()
    await results.getByRole('button', { name: 'Acid Burrower', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result).toContainText('Spit Acid')
    await expect(result).toContainText('Darrington Press Community Gaming')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Acid Burrower', level: 1 })).toBeVisible()
    const [burrower] = await made(page, world.id, before, 'Acid Burrower')
    expect(burrower.type).toBe('npc')
    expect(burrower.fields).toEqual(expect.arrayContaining([{ key: 'Difficulty', value: '14' }, { key: 'HP', value: '8' }]))
    // Words from the rules text find the rules too.
    await open(page, `/w/${world.slug}/lookup`)
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Daggerheart')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('vulnerable')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await expect(page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Conditions', exact: true })).toBeVisible()
    expect(elsewhere).toEqual([])
  } finally {
    await forget(page, world.id, before)
  }
})

test('the Pathfinder 2e and Starfinder 2e core rules come with the app, with their licence and the book each is from', async ({ page, world }) => {
  const elsewhere: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) elsewhere.push(r.url())
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  try {
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Pathfinder 2e')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('goblin warrior')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    const results = page.getByRole('list', { name: 'Results' })
    await results.getByRole('button', { name: 'Goblin Warrior', exact: true }).click()
    const result = page.locator('.lookup-result')
    await expect(result).toContainText('Dogslicer +7')
    await expect(result).toContainText('Pathfinder Monster Core')
    await expect(result).toContainText('ORC License')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Goblin Warrior', level: 1 })).toBeVisible()
    const [goblin] = await made(page, world.id, before, 'Goblin Warrior')
    expect(goblin.type).toBe('npc')
    expect(goblin.fields).toEqual(expect.arrayContaining([{ key: 'AC', value: '16' }, { key: 'HP', value: '6' }, { key: 'Perception', value: '+2' }]))
    // Starfinder 2e: its own creatures, and the conditions it shares with Pathfinder.
    await open(page, `/w/${world.slug}/lookup`)
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Starfinder 2e')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('aeon guard trooper')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Aeon Guard Trooper', exact: true }).click()
    await expect(page.locator('.lookup-result')).toContainText('Starfinder')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('frightened')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await expect(page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Frightened', exact: true })).toBeVisible()
    expect(elsewhere).toEqual([])
  } finally {
    await forget(page, world.id, before)
  }
})

test('the Pathfinder 1e, Starfinder 1e and Blades in the Dark rules come with the app, each with its licence', async ({ page, world }) => {
  const elsewhere: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost')) elsewhere.push(r.url())
  })
  await open(page, `/w/${world.slug}/lookup`)
  const before = await pagesNow(page)
  const find = async (game: string, words: string, title: string) => {
    await page.getByRole('combobox', { name: 'Game' }).selectOption(game)
    await page.getByRole('searchbox', { name: 'Look up' }).fill(words)
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await page.getByRole('list', { name: 'Results' }).getByRole('button', { name: title, exact: true }).first().click()
    return page.locator('.lookup-result')
  }
  try {
    const cold = await find('Blades in the Dark', 'devil’s bargain', 'The Devil\'s Bargain')
    await expect(cold).toContainText('bonus die if you accept')
    await expect(cold).toContainText('John Harper')
    const pistol = await find('Starfinder 1e', 'azimuth laser pistol', 'Laser pistol, azimuth')
    await expect(pistol).toContainText('1d4 F')
    await expect(pistol).toContainText('Core Rulebook')
    await expect(pistol).toContainText('Open Game License 1.0a')
    const shaken = await find('Pathfinder 1e', 'shaken', 'Shaken')
    await expect(shaken).toContainText('–2 penalty on attack rolls')
    const owlbear = await find('Pathfinder 1e', 'owlbear', 'Owlbear')
    await expect(owlbear).toContainText('Open Game License 1.0a')
    await expect(owlbear.getByRole('link', { name: /OGL\.txt/ })).toHaveAttribute('href', 'https://wardedatlas.com/rules/OGL.txt')
    await page.getByRole('button', { name: 'Make the page' }).click()
    await expect(page.getByRole('heading', { name: 'Owlbear', level: 1 })).toBeVisible()
    const [bear] = await made(page, world.id, before, 'Owlbear')
    expect(bear.type).toBe('npc')
    expect(bear.fields).toEqual(expect.arrayContaining([{ key: 'CR', value: '4' }, { key: 'AC', value: '15' }, { key: 'Initiative', value: '+5' }]))
    expect(elsewhere).toEqual([])
  } finally {
    await forget(page, world.id, before)
  }
})

test.describe('players', () => {
  test.use({ view: 'player' })
  test('players can look up the rules, but nothing they find is kept', async ({ page, world }) => {
    await open(page, `/w/${world.slug}/lookup`)
    await expect(page.getByRole('heading', { name: 'Look it up', level: 1 })).toBeVisible()
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Daggerheart')
    await page.getByRole('searchbox', { name: 'Look up' }).fill('stress')
    await page.locator('.lookup-search').getByRole('button', { name: 'Search' }).click()
    await page.getByRole('list', { name: 'Results' }).getByRole('button', { name: 'Stress', exact: true }).click()
    await expect(page.locator('.lookup-result')).toContainText('Darrington Press')
    await expect(page.getByRole('button', { name: 'Make the page' })).toHaveCount(0)
    await expect(page.getByText('Keep it as')).toHaveCount(0)
  })
})
