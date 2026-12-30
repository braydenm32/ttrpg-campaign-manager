import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, open, setView, test, mapTool } from './fixtures'
import { getRecord } from './lib/records'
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
