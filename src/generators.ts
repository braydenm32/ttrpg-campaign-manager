/**
 * Random-table generators for improvising at the table. No AI: just curated tables.
 * Everything is system-agnostic; prices are in generic "gp" so they read naturally for most fantasy games.
 */
import { blankEntity, type Entity } from './db'
import { saidFor, TALE_PEOPLES, type Telling } from './generatorWords'
import { capital, personWithLook, personWords, withA } from './saying'
import { lodging, MENU_CHOICES, MENU_COINS, menuMarkdown, rollMenu, type House, type Menu, type MenuCoins } from './menu/menu'

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]
const pickN = <T>(xs: readonly T[], n: number): T[] => [...xs].sort(() => Math.random() - 0.5).slice(0, n)
const roll = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1))

const FIRST = [
  'Aldric', 'Brienne', 'Corvin', 'Dagny', 'Garran', 'Fenna', 'Garrick', 'Hilde', 'Isolde', 'Jory', 'Kestrel', 'Lysa',
  'Marek', 'Nim', 'Orla', 'Perrin', 'Quill', 'Rowan', 'Sabine', 'Tamsin', 'Ulric', 'Vesna', 'Wren', 'Yorick', 'Zara',
  'Bram', 'Cass', 'Dorn', 'Esme', 'Fitz', 'Greta', 'Hob', 'Ivo', 'Juna', 'Kael', 'Lark', 'Mira', 'Nox', 'Odo', 'Pip',
]
const LAST = [
  'Ashdown', 'Blackwood', 'Copperkettle', 'Dunmore', 'Emberly', 'Fairweather', 'Greaves', 'Hollow', 'Ironfoot',
  'Kettleburn', 'Longbarrow', 'Marsh', 'Nettle', 'Oakhart', 'Quickwater', 'Ravensworth', 'Stonebrook', 'Thistle',
  'Underhill', 'Vane', 'Whitlock', 'Yarrow',
]
const ANCESTRIES = ['human', 'human', 'human', 'elf', 'dwarf', 'halfling', 'gnome', 'half-orc', 'tiefling', 'dragonborn', 'half-elf', 'goblin']
const LOOKS = [
  'a crooked nose and a booming laugh', 'ink-stained fingers', 'a missing front tooth', 'immaculately braided hair',
  'a burn scar across one hand', 'mismatched eyes', 'an enormous moustache', 'a nervous tic', 'a fine but threadbare coat',
  'calloused, scarred knuckles', 'a sing-song voice', 'a stare that lingers too long', 'flour on everything',
  'a pet rat on one shoulder', 'tattoos of old sailing ships',
]
const MANNER = [
  'warm and chatty', 'suspicious of strangers', 'boastful', 'tired and blunt', 'overly formal', 'flirtatious',
  'distracted, always busy', 'superstitious', 'gruff but fair', 'gossipy', 'nervous', 'cheerfully greedy',
]
const WANTS = [
  'to pay off a debt to the wrong people', 'news of a missing sibling', 'to get out of this town', 'respect from the guild',
  'a rare ingredient from the wilds', 'to win back a lost love', 'revenge on a rival business', 'to keep a secret buried',
  'adventurers to clear out the cellar', 'a quiet life, finally',
]
const SECRETS = [
  'is an informant for the local thieves', 'is secretly nobility in hiding', 'once was an adventurer and ran away',
  'is being blackmailed', 'waters down the ale', 'knows where the old smuggler tunnels are', 'worships a forbidden god',
  'saw something terrible in the woods last week', 'is wanted in another city', 'is a doppelganger (the real one is in the cellar)',
]

export interface GeneratedNpc {
  name: string
  ancestry: string
  role: string
  look: string
  manner: string
  wants: string
  secret: string
  /** What the detail saying their people is called, when it isn't “Ancestry” (the world's own word, `Peoples.detail`). */
  detail?: string
}

/** A person. `o`: how this world is spoken of, and whose peoples they are of (src/generatorWords.ts). */
export function generateNpc(role = pick(['merchant', 'guard', 'farmer', 'priest', 'noble', 'scholar', 'sailor', 'thief', 'hunter', 'bard']), o?: Telling): GeneratedNpc {
  return {
    name: `${pick(FIRST)} ${pick(LAST)}`,
    ancestry: pick(o?.peoples?.names ?? (o?.building ? TALE_PEOPLES : ANCESTRIES)),
    ...(o?.peoples ? { detail: o.peoples.detail } : {}),
    role,
    look: pick(LOOKS),
    manner: pick(MANNER),
    wants: saidFor(pick(WANTS), o),
    secret: saidFor(pick(SECRETS), o),
  }
}

export function npcMarkdown(n: GeneratedNpc) {
  return `${capital(personWithLook(n))}.\n\n**Wants:** ${n.wants}.\n\n:::gm\n**Secret:** ${n.secret}.\n:::`
}

const TAVERN_A = ['Last', 'Gilded', 'Drunken', 'Rusty', 'Sleeping', 'Laughing', 'Crooked', 'Salty', 'Silver', 'Wandering', 'Howling', 'Lucky']
const TAVERN_B = ['Pony', 'Griffin', 'Tankard', 'Dragon', 'Goose', 'Barrel', 'Anchor', 'Lantern', 'Stag', 'Kraken', 'Wyvern', 'Boot']
const TAVERN_VIBE = [
  'smoky, loud and full of dockhands', 'quiet and candle-lit, favoured by scholars', 'rowdy with an arm-wrestling table',
  'cosy, with a roaring hearth and a sleeping dog', 'shabby but cheap, nobody asks questions', 'upscale, with velvet booths and a bard',
  'half-empty and a little eerie', 'packed with off-duty guards',
]
const RUMOURS = [
  'Lights have been seen in the old watchtower at night.', 'The mayor’s daughter has run off with a travelling performer.',
  'A merchant caravan went missing on the east road.', 'Someone is buying up all the silver in town.',
  'The well water tastes of copper since the earthquake.', 'A dragon was spotted over the mountains.',
  'The temple’s relic is a fake; the real one was stolen years ago.', 'Wolves are walking on two legs in the forest.',
  'There’s a reward for whoever clears the sewer of “the thing”.', 'A noble is hiring discreet adventurers. No questions.',
]

export interface GeneratedPlace {
  type: 'tavern' | 'shop'
  name: string
  summary: string
  body: string
  keeper: GeneratedNpc
  patrons: GeneratedNpc[]
  fields: { key: string; value: string }[]
  /** A shop's stock (saved as item pages held by the shop). Shops rolled before have it in `body`. */
  items?: ShopItem[]
}

/** The kind of house a tavern's air suggests: a shabby one is an alehouse, velvet booths a merchant's table. */
const houseOf = (vibe: string): House => (/shabby|dockhands/.test(vibe) ? 0 : /upscale/.test(vibe) ? 3 : /scholars|guards/.test(vibe) ? 2 : 1)

/**
 * A tavern: a keeper, two patrons, rumours and today's menu (src/menu/menu.ts), priced beside what a
 * mug of ale costs in this world. `menu`: one rolled already (the menu maker's), to open the house with.
 */
export function generateTavern(coins: MenuCoins = MENU_COINS, menu?: Menu, o?: Telling): GeneratedPlace {
  const keeper = generateNpc('innkeeper', o)
  const name = `The ${pick(TAVERN_A)} ${pick(TAVERN_B)}`
  const vibe = menu ? pick(TAVERN_VIBE.filter((v) => houseOf(v) === menu.choices.house)) : pick(TAVERN_VIBE)
  const patrons = [generateNpc(undefined, o), generateNpc(undefined, o)]
  const today = menu ?? rollMenu({ ...MENU_CHOICES, house: houseOf(vibe) })
  const rumours = pickN(RUMOURS, 3).map((r) => saidFor(r, o))
  const beds = lodging(today, coins)
  const room = beds.length ? `${beds[beds.length > 2 ? 1 : 0].price} a night` : 'no beds'
  const body = [
    `A tavern that’s ${vibe}. Run by [[${keeper.name}]].`,
    menuMarkdown(today, coins),
    `### Patrons\n${patrons.map((p) => `- [[${p.name}]], ${withA(personWords({ manner: p.manner, role: p.role }))}`).join('\n')}`,
    // The heading is inside the passage: outside it, players and readers would see “Rumours” with nothing under it (WORLDBUILDING-11).
    `:::gm\n### Rumours\n${rumours.map((r) => `- ${r}`).join('\n')}\n:::`,
  ].join('\n\n')
  return { type: 'tavern', name, summary: `Tavern, ${vibe}`, body, keeper, patrons, fields: [{ key: 'Room', value: room }] }
}

const SHOP_KINDS: Record<string, { names: readonly string[]; stock: readonly (readonly [string, string])[] }> = {
  blacksmith: {
    names: ['Anvil & Ember', 'The Iron Maw', 'Hammerfall Forge', 'Sparks & Steel'],
    stock: [
      ['Dagger', '2 gp'], ['Longsword', '15 gp'], ['Battleaxe', '10 gp'], ['Shield', '10 gp'], ['Chain shirt', '50 gp'],
      ['Horseshoes (4)', '2 gp'], ['Crowbar', '2 gp'], ['Masterwork blade (on request)', '300 gp'], ['Arrowheads (20)', '1 gp'],
    ],
  },
  'general store': {
    names: ['Odds & Ends', 'The Well-Stocked Pack', 'Barrow’s Goods', 'Everything But Dragons'],
    stock: [
      ['Rope, 50 ft', '1 gp'], ['Torches (10)', '1 sp'], ['Rations (1 day)', '5 sp'], ['Bedroll', '1 gp'], ['Lantern', '5 gp'],
      ['Backpack', '2 gp'], ['Chalk', '1 cp'], ['Tinderbox', '5 sp'], ['Waterskin', '2 sp'],
    ],
  },
  alchemist: {
    names: ['The Bubbling Flask', 'Mortar & Moonlight', 'Fumes & Fortunes', 'Vials of Vesna'],
    stock: [
      ['Healing potion', '50 gp'], ['Antitoxin', '50 gp'], ['Alchemist’s fire', '50 gp'], ['Acid (vial)', '25 gp'],
      ['Smelling salts', '1 gp'], ['Holy water', '25 gp'], ['Suspicious love tonic', '10 gp'],
    ],
  },
  'magic shop': {
    names: ['Curios & Cantrips', 'The Arcane Attic', 'Wands & Wonders', 'Glimmerglass Emporium'],
    stock: [
      ['Spell scroll (1st level)', '75 gp'], ['Bag of holding', '500 gp'], ['Driftglobe', '200 gp'], ['Cloak of protection', '600 gp'],
      ['Wand of magic missiles', '400 gp'], ['Everburning torch', '25 gp'], ['Unidentified ring', 'worth unknown'],
    ],
  },
}
export type ShopKind = string
export const SHOP_KIND_NAMES = Object.keys(SHOP_KINDS)

/** How a shop is rolled: its kind (one of SHOP_KIND_NAMES, or `table:<id>` for one of your "Stock: …" tables), prices, town and stock. */
export interface ShopPick {
  kind: ShopKind
  prices: 'bargain' | 'fair' | 'steep'
  town: 'village' | 'town' | 'city'
  stock: 'sparse' | 'some' | 'full'
}
export const SHOP_PICK: ShopPick = { kind: 'blacksmith', prices: 'fair', town: 'town', stock: 'some' }
export const PRICE_LABELS: Record<ShopPick['prices'], string> = { bargain: 'Bargain prices', fair: 'Fair prices', steep: 'Steep prices' }
export const TOWN_LABELS: Record<ShopPick['town'], string> = { village: 'In a village', town: 'In a town', city: 'In a city' }
export const STOCK_LABELS: Record<ShopPick['stock'], string> = { sparse: 'Little in stock', some: 'Some stock', full: 'Full shelves' }

/** One thing a generated shop sells: it becomes an item page held by the shop when the shop is saved. */
export interface ShopItem {
  name: string
  price: string
  quantity?: number
}

/** Your own shop kinds: tables named "Stock: Spaceport chandler", one thing per line, "Plasma cell | 40 cr". */
export function stockTables(tables: Pick<Entity, 'id' | 'name' | 'type' | 'entries'>[]) {
  return tables.filter((t) => t.type === 'table' && /^stock\s*:\s*\S/i.test(t.name)).map((t) => ({ id: t.id, kind: `table:${t.id}`, label: t.name.replace(/^stock\s*:\s*/i, '').trim() }))
}

/** A table's lines as things to sell ("Plasma cell | 40 cr"; "3x" in front makes a line come up more often). */
function stockLines(t: Pick<Entity, 'entries'>): (readonly [string, string])[] {
  const out: (readonly [string, string])[] = []
  for (const raw of t.entries ?? []) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^(\d+)\s*[x×]\s+(.+)$/i)
    const [name, price = ''] = (m ? m[2] : line).split('|').map((x) => x.trim())
    if (!name) continue
    for (let i = 0; i < (m ? Math.min(10, Number(m[1])) : 1); i++) out.push([name, price] as const)
  }
  return out
}

/** "15 gp" made cheaper or dearer: whole coins, never below 1; small change and "worth unknown" stay as they are. */
export function scalePrice(price: string, by: number) {
  const m = price.match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/)
  if (!m || by === 1) return price
  const n = Number(m[2].replace(/,/g, ''))
  if (!Number.isFinite(n) || n < 2) return price
  return `${m[1]}${Math.max(1, Math.round(n * by)).toLocaleString('en')}${m[3]}`
}

/** The price in gp, when it is in gp (for leaving dear things out of a village shop). */
const gpOf = (price: string) => {
  const m = price.match(/(\d[\d,]*)\s*gp\b/i)
  return m ? Number(m[1].replace(/,/g, '')) : 0
}

/**
 * A shop: a keeper, a name and things to sell, which become item pages (GM only) held by the shop when
 * it's saved, so the Stock table and "Sold to the party" work on it. Prices make everything cheaper or
 * dearer; a village has fewer and cheaper things and one of each, a city more of each; stock is how
 * much is on the shelves. `tables`: the world's tables, for a `table:<id>` kind.
 */
export function generateShop(choice: ShopKind | Partial<ShopPick>, tables: Pick<Entity, 'id' | 'name' | 'type' | 'entries'>[] = [], telling?: Telling): GeneratedPlace {
  const o: ShopPick = { ...SHOP_PICK, ...(typeof choice === 'string' ? { kind: choice } : choice) }
  const own = o.kind.startsWith('table:') ? tables.find((t) => t.id === o.kind.slice(6)) : undefined
  const builtIn = SHOP_KINDS[o.kind] ?? SHOP_KINDS.blacksmith
  const kind = own ? own.name.replace(/^stock\s*:\s*/i, '').trim() || 'shop' : SHOP_KINDS[o.kind] ? o.kind : 'blacksmith'
  const keeper = generateNpc(kind === 'blacksmith' ? 'smith' : kind === 'alchemist' ? 'alchemist' : 'shopkeeper', telling)
  const name = own ? `${keeper.name.split(' ').pop()}’s ${kind[0].toUpperCase()}${kind.slice(1)}` : pick(builtIn.names)
  // The same thing twice on a table only makes it likelier; it's still sold once.
  const all = [...new Map((own ? stockLines(own) : builtIn.stock).map((x) => [x[0].toLowerCase(), x])).values()]
  const affordable = o.town === 'village' ? all.filter(([, p]) => gpOf(p) <= 100) : all
  const choose = affordable.length >= 2 ? affordable : all
  const count = o.stock === 'sparse' ? roll(2, 3) : o.stock === 'full' ? choose.length : roll(4, 6)
  const by = (o.prices === 'bargain' ? 0.8 : o.prices === 'steep' ? 1.5 : 1) * (o.town === 'village' ? 0.9 : o.town === 'city' ? 1.2 : 1)
  const items: ShopItem[] = pickN(choose, Math.min(count, choose.length)).map(([n, p]) => {
    const many = o.town === 'village' || gpOf(p) >= 100 ? 1 : o.town === 'city' ? roll(1, 4) : roll(1, 2)
    return { name: n, price: scalePrice(p, by), ...(many > 1 ? { quantity: many } : {}) }
  })
  const haggle = pick(['won’t budge on price', 'loves to haggle', 'gives discounts to regulars', 'charges strangers double'])
  const hook = pick([
    'is short on a key material and will pay well for it', 'has a locked chest nobody can open', 'is being leaned on by a protection racket',
    'is looking for an apprentice', 'sold a cursed item by mistake and wants it back',
  ])
  const body = [`${capital(withA(kind))} run by [[${keeper.name}]], who ${haggle}.`, `:::gm\n**Hook:** the owner ${hook}.\n:::`].join('\n\n')
  return { type: 'shop', name, summary: `${kind[0].toUpperCase()}${kind.slice(1)}`, body, keeper, patrons: [], fields: [{ key: 'Haggling', value: haggle }], items }
}

/** A generated shop's stock as text (for the preview and the Lectern's result card). */
export function stockText(items: ShopItem[] = []) {
  return items.map((i) => `- ${i.name}${i.quantity ? ` × ${i.quantity}` : ''}: ${i.price || 'no price'}`).join('\n')
}

/** "Place it in" a village or a city: the town choice that fits it, from its name, summary or tags. */
export function townOf(place: Pick<Entity, 'name' | 'summary' | 'tags'> | undefined): ShopPick['town'] | undefined {
  const text = place ? `${place.name} ${place.summary} ${place.tags.join(' ')}`.toLowerCase() : ''
  if (/\b(village|hamlet|steading|farmstead|outpost)\b/.test(text)) return 'village'
  if (/\b(city|capital|metropolis)\b/.test(text)) return 'city'
  if (/\btown\b/.test(text)) return 'town'
  return undefined
}

/** Lines an NPC might open with, for improvising conversations. */
export function npcGreeting(n: GeneratedNpc, o?: Telling) {
  const line = pick([
    `“Well met, travellers. Name’s ${n.name.split(' ')[0]}. What’ll it be?”`,
    `“Don’t touch that. …Sorry. Long day. What do you need?”`,
    `“Adventurers, eh? Last lot didn’t pay their tab.”`,
    `“If you’re here about the noise last night, I didn’t see anything.”`,
    `“Ah! Customers! Come in, come in, mind the cat.”`,
  ])
  return saidFor(line, o)
}

/** What a made person's page says of them: their people, under the world's own word for it, and their role. */
export const npcFields = (n: GeneratedNpc) => [
  { key: n.detail ?? 'Ancestry', value: n.ancestry },
  { key: 'Role', value: n.role },
]

/** A generated NPC as a codex page (GM only to start with). “generated” is a tag of the GM's own: players would read how the page was made (FIRSTRUN-26). */
export function npcToEntity(worldId: string, n: GeneratedNpc, parentId?: string): Entity {
  const e = blankEntity(worldId, 'npc', n.name)
  e.summary = capital(personWords(n))
  e.body = npcMarkdown(n)
  e.parentId = parentId
  e.gmTags = ['generated']
  e.fields = npcFields(n)
  return e
}

/** A generated tavern or shop as codex pages: the place first, then its keeper and patrons inside it. */
export function placeToEntities(worldId: string, place: GeneratedPlace, parentId?: string): Entity[] {
  const p = blankEntity(worldId, 'shop', place.name)
  p.summary = place.summary
  p.body = place.body
  p.fields = place.fields
  p.parentId = parentId
  p.tags = [place.type]
  p.gmTags = ['generated']
  // What a shop sells: item pages held by it, GM only until you reveal them, each with its price.
  const items = (place.items ?? []).map((i) => {
    const e = blankEntity(worldId, 'item', i.name)
    e.heldBy = p.id
    e.gmTags = ['generated']
    if (i.price) e.fields = [{ key: 'Price', value: i.price }]
    if (i.quantity && i.quantity > 1) e.quantity = i.quantity
    return e
  })
  // The keeper and patrons live inside the new place, so they show up when it's clicked on a map.
  return [p, ...[place.keeper, ...place.patrons].map((n) => npcToEntity(worldId, n, p.id)), ...items]
}
