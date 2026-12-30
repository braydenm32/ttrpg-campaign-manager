import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, open, setView, test, mapTool } from './fixtures'
import { allText } from './lib/checks'
import { getRecord, patchRecord, putBack } from './lib/records'
import { splitSecrets } from './lib/secrets'
import type { FogShape } from '../src/db'
import { adviceFor } from '../src/arms/advice'
import { blazon } from '../src/arms/blazon'
import { parseExampleFiles } from '../src/example/parse'
import { MAPS } from '../src/example/maps'
import type { ExToken } from '../src/example/types'
import { dressLink } from '../src/fashion'
import { pointRevealed } from '../src/fog'
import { coinKey, readPrices } from '../src/purse'

/**
 * Vael Ardith shows December's features (the owner's answer 20b): coats of arms on three factions,
 * Dress on two, an open shop with things a recruit's purse can buy, wants and hooks on Varra (the ones
 * players know on her page, the GM's own kept apart), and the Glass Barrow ready for a fight: the
 * party's tokens down and the fog on in Party's view, uncovering what the characters see. The Start
 * Here tour ends at the Toolbox. Written by hand in worlds/vael-ardith and src/example/maps.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const FIT = 'https://fashionhistory.fitnyc.edu'

const read = () => {
  const root = join(import.meta.dirname, '../worlds/vael-ardith')
  const files = Object.fromEntries(
    readdirSync(root, { recursive: true })
      .map((p) => String(p).replaceAll('\\', '/'))
      .filter((p) => p.endsWith('.md'))
      .map((p) => [p, readFileSync(join(root, p), 'utf8')]),
  )
  return { files, ...parseExampleFiles(files, MAPS) }
}

test('the Markdown: arms a herald would pass, Dress that links, an open shop, Varra’s wants, and a battle map’s tokens', () => {
  const { content, problems } = read()
  expect(problems).toEqual([])
  const page = (key: string) => content.pages.find((p) => p.key === key)!

  // Arms on three factions players can read, each kept exactly as written and keeping the classic rules.
  const withArms = content.pages.filter((p) => p.arms)
  expect(Object.fromEntries(withArms.map((p) => [p.name, blazon(p.arms!)]))).toEqual({
    'The Ninth Lantern': 'Sable, a lantern Or within a bordure argent charged with eight flames sable.',
    'The Barge Clans': 'Azure, a lymphad argent and a base wavy argent.',
    'The Rook-Court': 'Argent, a raven close sable and on a chief sable a feather argent.',
  })
  for (const p of withArms) {
    expect(p.type, p.name).toBe('faction')
    expect(p.players, p.name).toBe(true)
    expect(adviceFor(p.arms!, false), p.name).toEqual([])
  }

  // Dress on two factions names a period or a people the app links to.
  const dress = (key: string) => page(key).fields!.find((f) => f.key === 'Dress')!.value
  expect(dressLink(dress('f-ninth-lantern'))?.url).toBe(`${FIT}/1520-1529/`)
  expect(dressLink(dress('f-church-saint'))?.url).toBe(`${FIT}/byzantine/`)

  // Hesk's Chandlery is open, and holds things with prices; the party's coppers buy the cheap ones.
  const hesk = page('hesks-chandlery')
  expect([hesk.type, hesk.players, hesk.shopOpen]).toEqual(['shop', true, true])
  const stock = content.pages.filter((p) => p.type === 'item' && p.heldBy === 'hesks-chandlery')
  expect(stock.map((i) => i.name).sort()).toEqual(['Beeswax Candle', 'Plain Lantern', 'Tallow Dips'])
  const purse = content.world.partyCoin ?? []
  const affordable = stock.filter((i) => {
    const price = readPrices(i.fields!.find((f) => f.key === 'Price')!.value)![0]
    expect(price, i.name).toBeTruthy()
    expect(i.players, i.name).toBe(true)
    return price.amount <= (purse.find((c) => coinKey(c.name) === coinKey(price.coin))?.amount ?? 0)
  })
  expect(affordable.map((i) => i.name).sort()).toEqual(['Beeswax Candle', 'Tallow Dips'])
  // No other shop is open (one is enough for the example).
  expect(content.pages.filter((p) => p.shopOpen).map((p) => p.key)).toEqual(['hesks-chandlery'])

  // Varra's wants and hooks: three her player knows, two the GM keeps. Nothing GM-only among the known ones.
  const varra = page('varra')
  expect(varra.hooks).toHaveLength(3)
  expect(varra.gmHooks).toHaveLength(2)
  expect(varra.hooks!.join(' ')).not.toMatch(/Grashka|Kingslayer|Sallow/)
  expect(content.pages.filter((p) => p.hooks || p.gmHooks).map((p) => p.key)).toEqual(['varra'])

  // The Glass Barrow: the five characters (their own pages, which players can read), three foes with no
  // page, named in words players may see, and Party's view on. The map itself stays GM only.
  const barrow = MAPS.find((m) => m.key === 'glass-barrow')!
  expect([barrow.players, barrow.partyView]).toEqual([undefined, true])
  const tokens = barrow.tokens!
  expect(tokens.filter((t) => t.side === 'pc').map((t) => t.page).sort()).toEqual(['borrin', 'quorl', 'tick', 'varra', 'ysse'])
  for (const t of tokens.filter((x) => x.side === 'pc')) expect([page(t.page!).type, page(t.page!).players]).toEqual(['pc', true])
  expect(tokens.filter((t) => t.side === 'foe').map((t) => [t.name, t.page])).toEqual([
    ['Glass-spider', undefined],
    ['Glass-spider', undefined],
    ['The Cold Captain', undefined],
  ])
  // No other map has tokens or fog of its own yet.
  expect(MAPS.filter((m) => m.tokens || m.partyView).map((m) => m.key)).toEqual(['glass-barrow'])

  // The check refuses a token whose name is a GM-only page's (players see that name), and one with neither.
  const secret = content.pages.find((p) => !p.players && p.type === 'npc')!
  const more: ExToken[] = [{ name: secret.name, side: 'foe', at: [0, 0] }, { side: 'foe', at: [0, 0] }]
  const bad = parseExampleFiles(read().files, [...MAPS.filter((m) => m.key !== 'glass-barrow'), { ...barrow, tokens: [...tokens, ...more] }])
  expect(bad.problems.map((p) => p.message)).toEqual([
    expect.stringContaining(`players see a token's "name", and "${secret.name}" is the name of a GM-only page`),
    expect.stringContaining('give it a "page" (a key) or, for a token with no page, a "name"'),
  ])
})

test('in the app: the Glass Barrow opens with the party’s tokens down and the fog uncovering what they see', async ({ page, world }) => {
  test.setTimeout(120_000)
  const map = world.map('The Glass Barrow')
  type PinRow = { id: string; mapId: string; label: string; visibility: string; position?: [number, number]; entityId?: string; token?: { side: string } }
  const tokens = (world.dump.pins as PinRow[]).filter((p) => p.mapId === map.id && p.token)
  // Ordinary token pins: named as players may see them, all shown so the fog and Party's view decide.
  expect(tokens.map((t) => `${t.token!.side}:${t.label}`).sort()).toEqual([
    'foe:Glass-spider',
    'foe:Glass-spider',
    'foe:The Cold Captain',
    'pc:Borrin Halt',
    'pc:Quorl Many-Words',
    'pc:Tibbet Marlowe',
    'pc:Varra Nine-Knuckles',
    'pc:Ysse Lampwright',
  ])
  expect(new Set(tokens.map((t) => t.visibility))).toEqual(new Set(['players']))
  for (const t of tokens.filter((x) => x.token!.side === 'pc')) expect(world.dump.entities.find((e) => e.id === t.entityId)?.name).toBe(t.label)
  expect(tokens.filter((t) => t.token!.side === 'foe' && t.entityId)).toEqual([])
  // On the middle of a square (70 px).
  for (const t of tokens) expect(t.position!.map((n) => (n - 35) % 70)).toEqual([0, 0])
  expect((map as { fog?: unknown }).fog).toEqual({ on: true, shapes: [], uncover: 'party' })

  await open(page, `/w/${world.slug}/maps/${map.id}`)
  await expect(page.locator('.map-token')).toHaveCount(8)
  await expect(page.locator('.fog-layer')).toHaveCount(1)
  // (as the Start Here tour says: What players see, How it lifts; the Tokens bar says so too)
  await (await mapTool(page, 'What players see')).click()
  await expect(page.locator('.players-see .see-lifts').getByRole('radio', { name: 'Party’s view' })).toHaveAttribute('aria-checked', 'true')
  await (await mapTool(page, 'Tokens')).click()
  const more = page.locator('.tokens-panel .tokens-more')
  if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
  await expect(more.locator('.tokens-uncovering')).toContainText('Uncovering Party’s view')
  // Opened on the GM's device, it works out what the characters see: their street is uncovered (the
  // bakery with the spiders too), the Cold Room a hundred feet below is not, so the Captain is left to the fog.
  const shapes = async () => ((await getRecord(page, 'maps', map.id)) as { fog?: { shapes: FogShape[] } } | undefined)?.fog?.shapes ?? []
  await expect.poll(async () => (await shapes()).length, { timeout: 30_000 }).toBeGreaterThan(0)
  const fog = await shapes()
  expect(fog.every((s) => s.id.startsWith('seen:') && s.mode === 'reveal')).toBe(true)
  const at = (label: string) => tokens.filter((t) => t.label === label).map((t) => pointRevealed(fog, t.position!))
  expect([...at('Varra Nine-Knuckles'), ...at('Ysse Lampwright'), ...at('Glass-spider')]).toEqual([true, true, true, true])
  expect(at('The Cold Captain')).toEqual([false])
})

test('in the app: arms, Dress, the open shop and Varra’s wants, for the GM and as players see them', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const varra = world.page('Varra Nine-Knuckles')
  // The GM's own wants and hooks are kept with the world's owner, never on her page.
  const gmHooks = (world.world as { gmScreen?: { hooks?: Record<string, { text: string }[]> } }).gmScreen?.hooks
  expect(Object.keys(gmHooks ?? {})).toEqual([varra.id])
  expect(gmHooks![varra.id].map((h) => h.text).join(' ')).toContain('Sallow')
  expect(JSON.stringify((varra as { hooks?: unknown }).hooks)).not.toContain('Sallow')

  await open(page, `${w}/p/${world.pageSlug('The Ninth Lantern')}`)
  await expect(page.getByRole('button', { name: 'The arms of The Ninth Lantern: show them large' })).toBeVisible()
  await expect(page.locator('.facts').first().getByRole('link', { name: 'What was worn' })).toHaveAttribute('href', `${FIT}/1520-1529/`)

  await open(page, `${w}/p/${world.pageSlug('Hesk\'s Chandlery')}`)
  const stock = page.locator('#page-stock')
  await expect(stock.getByLabel('Players can buy here')).toBeChecked()
  await expect(stock.locator('tbody tr')).toHaveCount(3)

  await open(page, `${w}/p/${world.pageSlug('Varra Nine-Knuckles')}`)
  await expect(page.locator('.wants-box .wants-list li')).toHaveCount(5)
  await expect(page.locator('.wants-box')).toContainText('Find out what Sergeant Vosk knows about her family')
  await expect(page.locator('.wants-box')).toContainText('Sallow')
  try {
    await setView(page, world, 'player')
    await open(page, `${w}/p/${world.pageSlug('Varra Nine-Knuckles')}`)
    await expect(page.locator('.wants-box .wants-list li')).toHaveCount(3)
    await expect(page.locator('.wants-box')).not.toContainText('Sallow')
    await open(page, `${w}/p/${world.pageSlug('The Rook-Court')}`)
    await expect(page.getByRole('button', { name: 'The arms of The Rook-Court: show them large' })).toBeVisible()
  } finally {
    await setView(page, world, 'gm')
  }
})

test('the Start Here tour ends at the Toolbox, naming it as a laptop and a phone show it', async ({ page, world }) => {
  const tour = read().content.pages.find((p) => p.key === 'guide-start')!.body!
  // The stops are the bold-led paragraphs before Handy numbers.
  const stops = [...tour.slice(0, tour.indexOf('### Handy numbers')).matchAll(/^\*\*([^*]+?)\.\*\*/gm)].map((m) => m[1])
  expect(stops.at(-1)).toBe('Everything else: the Toolbox')
  expect(stops).toContain('A battle map, ready')
  const last = tour.slice(tour.indexOf('**Everything else: the Toolbox.**')).split('\n')[0]
  for (const words of ['at the foot of the sidebar', '**More** on the bar along the bottom', '**Find a tool…**', '**Coat-of-arms maker**', '**Dress that links to its period**', '**Wants and hooks**'])
    expect(last).toContain(words)
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Start Here')}`)
  await expect(page.locator('main')).toContainText('Everything else: the Toolbox.')
  // It reads as a guide: no trail of lists above it, no empty picture box before its words (FIRSTRUN-8).
  await expect(page.locator('.entity-head .kicker')).toContainText('A guide to this example')
  await expect(page.locator('main nav.crumbs')).toHaveCount(0)
  await expect(page.locator('main .portrait-placeholder')).toHaveCount(0)
  // The words it names are the Toolbox's own.
  await open(page, `/w/${world.slug}/more`)
  await expect(page.getByRole('searchbox', { name: 'Find a tool' })).toHaveAttribute('placeholder', 'Find a tool…')
  for (const tool of ['Coat-of-arms maker', 'Dress that links to its period', 'Wants and hooks']) await expect(page.getByRole('button', { name: `Star ${tool}`, exact: true })).toBeVisible()
})

/**
 * Lines players could read that were meant for the GM (the owner's answer 2): what moved into the GM's
 * part of each page, or was said another way. `gm` is a piece the GM still reads there and players never do;
 * `gone` is wording nobody should meet again.
 */
const MENDED: { page: string; gm?: string[]; gone?: string[] }[] = [
  { page: 'Sabe Hallows', gone: ['hands a PC'] },
  { page: 'The Drowned Man', gm: ['What the party can find', 'halfway to Sevenhaven'] },
  { page: 'Brother Iosune', gm: ['He fears being told, once too often'], gone: ['wants the PCs'] },
  { page: 'Skrell Already-Gone', gone: ['tells the PCs'] },
  { page: 'The Last Wardens', gone: ['reaches the PCs'] },
  { page: 'Kettle Brindlewake', gm: ['She tells the PCs first'], gone: ['likes the PCs best'] },
  { page: 'The Barge Clans', gone: ['fond of the PCs'] },
  { page: "Old Tally's Coin", gm: ['DC 15 to pick', 'Ottoline sleeps across the threshold'] },
  { page: 'The Price Was an Arm', gm: ['Investigation DC 13', 'ask Fennick, Pell or Brother Audit'] },
  { page: 'The Wager on Never', gm: ['what he saw at the oil store, he won\'t now'] },
  { page: 'The Standing Village', gm: ['The campaign ends on the full Ember', 'if anyone thinks to draw them', 'the standing turn their heads east'] },
]

test('the words players can read are never meant for the GM: no “the PCs”, no DC, no dice to roll', () => {
  const { content } = read()
  // Said to the table, never to a player. A guide for players and a character's own notes may say more.
  const forGm = /\bPCs?\b|\bNPCs?\b|\bDC ?\d|\bInvestigation\b|\bPerception\b|\bthe party (can|could|asks|will|ever|knows)\b|\bHP \d|\blevels? \d/
  const seen = content.pages
    .filter((p) => p.players && p.key !== 'guide-players')
    .flatMap((p) => [p.summary, ...splitSecrets(p.body ?? '').filter((s) => s.kind === 'text').map((s) => s.body), ...(p.fields ?? []).filter((f) => !f.gm).map((f) => f.value), ...(p.steps ?? []), ...(p.rewards ?? []), ...(p.hooks ?? []), ...(p.relations ?? []).filter((r) => r.known).map((r) => r.note)].map((t) => ({ page: p.name, line: t?.match(new RegExp(`.{0,60}(${forGm.source}).{0,60}`))?.[0] })))
    .filter((x) => x.line)
  expect(seen).toEqual([])
  expect(content.world.system).toBe('D&D 5e (2024)')
  expect(content.world.campaign!.description).not.toMatch(forGm)
})

test('what moved into the GM’s part of those pages stays with the GM, and never reaches Player view', async ({ page, world }) => {
  test.setTimeout(180_000)
  const flat = (t: string) => t.replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  const readAll = async (name: string) => {
    await open(page, `/w/${world.slug}/p/${world.pageSlug(name)}`)
    return flat(await allText(page))
  }
  // Planted: the check would see each of them, because the GM does.
  for (const m of MENDED.filter((x) => x.gm)) {
    const text = await readAll(m.page)
    for (const words of m.gm!) expect(text, `${m.page}, the GM's view`).toContain(words)
  }
  try {
    await setView(page, world, 'player')
    for (const m of MENDED) {
      const text = await readAll(m.page)
      expect(text, m.page).toContain(flat(m.page))
      for (const words of [...(m.gm ?? []), ...(m.gone ?? [])]) expect(text, `${m.page}, as players see it`).not.toContain(words)
    }
  } finally {
    await setView(page, world, 'gm')
  }
})

test('three quests have steps and rewards, players see only their own, session 1 is written up without counting as played, and its story draws on it', async ({ page, world }) => {
  test.setTimeout(120_000)
  const { content } = read()
  expect(content.pages.filter((p) => p.steps).map((p) => p.key).sort()).toEqual(['q-drowned-man', 'q-kettles-cargo', 'q-payday'])
  type Line = { text: string; known?: boolean; done?: boolean; coins?: { name: string; amount: number }[] }
  const quest = world.page("Kettle's Cargo") as unknown as { objectives: Line[]; rewards: Line[] }
  expect(quest.objectives.map((o) => [!!o.known, o.done])).toEqual([[true, false], [true, false], [true, false], [false, false], [false, false]])
  // Coin in the words goes to the purse when it is handed over.
  expect(quest.rewards[0].coins).toEqual([{ name: 'sp', amount: 20 }])
  const s1 = world.session(1) as unknown as { id: string; happened?: string; recap: string; visibility: string; playedAt?: number }
  expect(s1.happened).toContain('It’s cold under the glass'.replace('’', "'"))
  expect([s1.recap, s1.visibility, s1.playedAt]).toEqual(['', 'gm', undefined])

  // The story and its chapter stay with the GM; which session it draws on is never on the chapter itself.
  const story = world.page('What the Lamp Was Fed')
  const chapter = world.page('One Breath') as unknown as { id: string; parentId?: string; customType?: string; visibility: string }
  expect([chapter.customType, chapter.parentId, chapter.visibility]).toEqual(['chapter', story.id, 'gm'])
  expect((world.world as { gmScreen?: { storyNotes?: Record<string, unknown> } }).gmScreen?.storyNotes).toEqual({ [chapter.id]: { session: s1.id } })
  expect(JSON.stringify(chapter)).not.toContain(s1.id)

  await open(page, `/w/${world.slug}/stories`)
  await expect(page.locator('main')).toContainText('What the Lamp Was Fed')
  await open(page, `/w/${world.slug}/p/${world.pageSlug("Kettle's Cargo")}`)
  await expect(page.locator('main')).toContainText('Find the thirteenth crate')
  try {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${world.pageSlug("Kettle's Cargo")}`)
    await expect(page.locator('main')).toContainText('under the toll bridge after dark')
    const text = await allText(page)
    for (const secret of ['thirteenth crate', "company's own good oil", 'what Kettle has read']) expect(text).not.toContain(secret)
    await open(page, `/w/${world.slug}/stories`)
    expect(await allText(page)).not.toContain('What the Lamp Was Fed')
  } finally {
    await setView(page, world, 'gm')
  }
})

/** The five recruits' numbers as the D&D 5e sheet has them: AC, HP, Initiative, Passive Perception and, for the three who cast spells, their DC; the background is one the free 2024 rules have. */
const RECRUITS: Record<string, { ac: string; hp: string; init: string; pp: string; dc?: string; from: string }> = {
  'Varra Nine-Knuckles': { ac: '16', hp: '13', init: '+1', pp: '11', from: 'Soldier' },
  'Ysse Lampwright': { ac: '12', hp: '8', init: '+2', pp: '13', dc: '13', from: 'Sage' },
  'Borrin Halt': { ac: '15', hp: '13', init: '+3', pp: '14', dc: '12', from: 'Soldier (pathfinder)' },
  'Tibbet Marlowe': { ac: '14', hp: '9', init: '+5', pp: '13', from: 'Criminal (street child)' },
  'Quorl Many-Words': { ac: '17', hp: '9', init: '+2', pp: '13', dc: '13', from: 'Acolyte' },
}

test('the five recruits’ numbers follow from their ability scores by the 2024 rules, and nothing in the world names a 2014-only feature', () => {
  const { content } = read()
  const of = (name: string) => content.pages.find((p) => p.name === name)!
  const detail = (name: string, key: string) => of(name).fields!.find((f) => f.key === key)?.value ?? ''
  // By hand: hit die and what the kind adds, armour (its number, the most Dexterity it takes, a shield), what else is on Initiative, and the ability spells use.
  const how: Record<string, { hp: number; ac: number; dexMost?: number; init?: number; cast?: string }> = {
    'Varra Nine-Knuckles': { hp: 10, ac: 16, dexMost: 0 },
    'Ysse Lampwright': { hp: 6, ac: 10, cast: 'INT' },
    'Borrin Halt': { hp: 10 + 1, ac: 12, cast: 'WIS' },
    'Tibbet Marlowe': { hp: 8, ac: 11, init: 2 },
    'Quorl Many-Words': { hp: 8, ac: 13 + 2, dexMost: 2, cast: 'WIS' },
  }
  for (const [name, h] of Object.entries(how)) {
    const line = detail(name, '5e')
    const mod = (ability: string) => Math.floor((Number(line.match(new RegExp(`${ability} (\\d+)`))![1]) - 10) / 2)
    const skill = Number(line.match(/Perception \+(\d+)/)?.[1] ?? mod('WIS'))
    expect({ hp: detail(name, 'HP'), ac: detail(name, 'AC'), init: detail(name, 'Initiative'), pp: detail(name, 'Passive Perception'), dc: detail(name, 'Spell save DC') }, name).toEqual({
      hp: String(h.hp + mod('CON')),
      ac: String(h.ac + Math.min(mod('DEX'), h.dexMost ?? 9)),
      init: `+${mod('DEX') + (h.init ?? 0)}`,
      pp: String(10 + skill),
      dc: h.cast ? String(10 + mod(h.cast)) : '',
    })
  }
  const all = JSON.stringify(content)
  expect(all).not.toMatch(/Natural Explorer|Primeval Awareness|Outlander|Urchin|half-orc|Destroy Undead|Favoured Enemy \(undead\)|the 2014 ones/i)
  expect(all).toContain('System Reference Document 5.2.1')
})

test('the five recruits have a D&D 5e sheet: each number once, under its heading, for the GM and for players, and the rest of the stat line stays with the GM', async ({ page, world }) => {
  const game = (world.dump.campaigns as unknown as { system: string }[]).map((c) => c.system)
  expect(game).toEqual(['D&D 5e (2024)'])
  try {
    for (const view of ['gm', 'player'] as const) {
      await setView(page, world, view)
      for (const [name, n] of Object.entries(RECRUITS)) {
        const pc = world.page(name)
        // Each detail is there once, and no number in it is said again in the GM's stat line.
        const keys = (pc.fields as { key: string }[]).map((f) => f.key)
        expect(new Set(keys).size, name).toBe(keys.length)
        const details = pc.fields as { key: string; value: string; gm?: boolean }[]
        for (const key of ['5e', 'Attacks', 'Features', ...(n.dc ? ['Spells'] : [])]) {
          const line = details.find((f) => f.key === key)!
          expect(line?.gm, `${name}, ${key}`).toBe(true)
          expect(line.value).not.toMatch(/\bHP \d|^AC \d/)
        }
        await open(page, `/w/${world.slug}/p/${pc.id}`)
        const facts = page.locator('dl.facts, .facts').first()
        await expect(facts).toContainText('Fighting')
        await expect(facts).toContainText('Senses')
        const says = (await facts.innerText()).replace(/\s+/g, ' ')
        expect(says).toMatch(new RegExp(`AC ${n.ac}\\b.*HP ${n.hp}\\b.*Initiative \\${n.init}\\b.*Speed 30 ft.*Passive Perception ${n.pp}\\b`, 'i'))
        if (n.dc) expect(says).toMatch(new RegExp(`Spell save DC ${n.dc}`, 'i'))
        else expect(says).not.toMatch(/Spell save DC/i)
        expect(says).toContain(n.from)
        // Players read those and no more of it: no ability scores, attacks, spells or features.
        const all = await allText(page)
        const kept = /\bSTR \d|Proficiency bonus|Graze|Relentless Endurance|Savage Attacker|dead-sight|Favoured Enemy|Hunter's mark|Arcane Recovery|Magic Initiate|Thaumaturge|Sneak Attack/i
        if (view === 'player') expect(all).not.toMatch(kept)
        else expect(all).toMatch(kept)
      }
    }
    await setView(page, world, 'gm')
    // The party's table reads them as columns.
    await open(page, `/w/${world.slug}/c/${world.dump.campaigns[0].id}`)
    const table = page.locator('.party-glance table')
    for (const [i, c] of ['AC', 'HP', 'Level', 'Passive Perception'].entries()) await expect(table.getByRole('columnheader').nth(i + 1)).toHaveText(c)
    await expect(table.getByRole('row', { name: /Borrin Halt/ }).getByRole('cell')).toContainText(['Borrin Halt', '15', '13', '1', '14'])
  } finally {
    await setView(page, world, 'gm')
  }
})

test('the party’s table shows armour and hit points first when the world names no system (Q3b)', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0].id
  await page.goto('/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { system: 'Any system' })
  const wasCampaign = await patchRecord(page, 'campaigns', campaign, { system: 'Any system' })
  try {
    await open(page, `/w/${world.slug}/c/${campaign}`)
    const table = page.locator('.party-glance table')
    await expect(table.getByRole('columnheader').nth(1)).toHaveText('AC')
    await expect(table.getByRole('columnheader').nth(2)).toHaveText('HP')
    await expect(table.getByRole('row', { name: /Borrin Halt/ })).toContainText('13')
  } finally {
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await putBack(page, 'campaigns', [[campaign, wasCampaign]])
  }
})

test('the pictures the example draws are kept small, as the drawn maps are (SPEED-12)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const kept = await page.evaluate(
    (id) =>
      new Promise<{ mime: string; size: number; name: string }[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction('assets').objectStore('assets').getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result.filter((a) => a.worldId === id && a.tags?.includes('example')).map((a) => ({ mime: a.mime, size: a.size, name: a.name })))
          }
        }
      }),
    world.id,
  )
  expect(kept.length).toBeGreaterThan(100)
  expect(kept.filter((a) => a.mime !== 'image/webp' || !a.name.endsWith('.webp'))).toEqual([])
  // 32.5 MB before, of it 28 MB drawings; about 6 MB now, portraits and maps with it.
  expect(kept.reduce((n, a) => n + a.size, 0)).toBeLessThan(10_000_000)
})
