/**
 * A tavern's menu for today (the sums; the panel is src/menu/menuPanel.tsx, the dishes src/menu/dishes.ts).
 *
 * A menu reads like a meal: there is always bread, ale and something from the pot, and a grander
 * house adds roasts, pies, fish, something from the garden and something sweet. What is on it depends
 * on the kind of house, the kitchen, the season and whether it is a fish day (no meat); every price
 * hangs on one number, what a mug of ale costs here (`MenuCoins`, the GM's own, gmScreen.menuCoins).
 *
 * A menu keeps only which dishes were picked (`Menu.picks`), so changing what ale costs changes the
 * prices without rolling again. Nothing here touches the database.
 */
import type { SeasonFeel } from '../db'
import { coinKey } from '../purse'
import { CLOSER, readOpener } from '../secretText'
import { ALE, ALE_COST, COURSES, DISHES, dishById, twinsOf, type Course, type Dish, type Fare } from './dishes'

export type House = 0 | 1 | 2 | 3
export const HOUSES: Record<House, string> = { 0: 'An alehouse', 1: 'A roadside inn', 2: 'A good inn', 3: 'A merchant’s table' }

export type Kitchen = 'all' | 'plain' | 'english' | 'french' | 'spice'
export const KITCHENS: Record<Kitchen, string> = {
  all: 'A bit of everything',
  plain: 'Plain country fare',
  english: 'Old English dishes',
  french: 'Old French dishes',
  spice: 'Spice road dishes',
}
const KITCHEN_FARE: Record<Kitchen, Fare | ''> = { all: '', plain: 'c', english: 'e', french: 'f', spice: 'x' }

export type Dearness = 'cheap' | 'fair' | 'dear'
export const DEARNESS: Record<Dearness, string> = { cheap: 'Cheap', fair: 'Fair prices', dear: 'Dear' }
const DEAR_BY: Record<Dearness, number> = { cheap: 0.75, fair: 1, dear: 1.5 }

export interface MenuChoices {
  house: House
  kitchen: Kitchen
  /** A day the kitchen serves no meat. */
  fishDay: boolean
  /** '' is any season. */
  season: SeasonFeel | ''
  prices: Dearness
}
export const MENU_CHOICES: MenuChoices = { house: 1, kitchen: 'all', fishDay: false, season: '', prices: 'fair' }

export interface MenuPick {
  id: string
  /** What the cook is proud of today. */
  special?: true
  /** None today, and why. */
  out?: string
}
export interface Menu {
  choices: MenuChoices
  picks: MenuPick[]
  /** What the host says about the food. */
  host: string
}

/** What a mug of good ale costs in this world: everything else is priced beside it. */
export interface MenuCoins {
  ale: number
  coin: string
}
export const MENU_COINS: MenuCoins = { ale: 4, coin: 'cp' }
/** The price a game's own book gives a mug of ale, where we know it. */
export function coinsFor(system: string): MenuCoins {
  if (/^pathfinder/i.test(system)) return { ale: 1, coin: 'cp' }
  if (/^starfinder/i.test(system)) return { ale: 1, coin: 'credit' }
  return MENU_COINS
}
/** A setting read back: a number above nothing and a coin of at most 20 plain letters, else the start. */
export function cleanCoins(c: Partial<MenuCoins> | undefined, start: MenuCoins = MENU_COINS): MenuCoins {
  const ale = Number(c?.ale)
  // Only the letters the shop's own reader (readPrices) and the server's price reader know.
  const coin = typeof c?.coin === 'string' ? c.coin.replace(/[^A-Za-z ]/g, '').replace(/ +/g, ' ').trim().slice(0, 20) : ''
  return { ale: Number.isFinite(ale) && ale > 0 ? Math.min(ale, 100000) : start.ale, coin: coin || start.coin }
}

/** A number from 0 up to 1. */
export type Rnd = () => number

/** How many of each course a house puts on the board. */
const BOARD: Record<House, Record<Course, number>> = {
  0: { drink: 2, bread: 1, pottage: 1, meat: 0, pie: 1, fish: 0, white: 1, greens: 0, sweet: 0 },
  1: { drink: 3, bread: 1, pottage: 2, meat: 1, pie: 1, fish: 1, white: 1, greens: 1, sweet: 1 },
  2: { drink: 4, bread: 2, pottage: 2, meat: 2, pie: 1, fish: 1, white: 1, greens: 2, sweet: 2 },
  3: { drink: 6, bread: 2, pottage: 3, meat: 3, pie: 2, fish: 2, white: 1, greens: 2, sweet: 3 },
}

export const COURSE_NAMES: Record<Course, string> = {
  drink: 'To drink',
  bread: 'Bread',
  pottage: 'From the pot',
  meat: 'Off the spit',
  pie: 'Baked',
  fish: 'Fish',
  white: 'Eggs and cheese',
  greens: 'From the garden',
  sweet: 'To finish',
}

const NONE_TODAY = [
  'the carter is late',
  'the last of it went to a wedding party',
  'the cook won’t say why',
  'a dog got into the larder',
  'the market had none worth buying',
  'the lord’s steward bought the lot',
  'it turned in the heat',
  'ask again tomorrow',
]

const HOST_SAYS = [
  'Bread’s from this morning. Don’t ask about yesterday’s.',
  'The pot’s been on since market day, and it’s the better for it.',
  'You’ll want the ale, not the water. Nobody wants the water.',
  'Eat it hot. It doesn’t improve.',
  'My mother’s way of doing it, and her mother’s. Complaints go to them.',
  'If you can’t pay, you can wash pots. There are a lot of pots.',
  'We had a lord through here once. He had seconds.',
  'It’s spiced the way the caravans taught us. Mind your tongue on the first bite.',
  'No knives at the table but your eating knife.',
  'Trencher’s a farthing extra if you eat it.',
  'The cook’s in a temper, so it’ll be good tonight.',
  'Whatever you heard about the pies, it was the other inn.',
  'Sit near the fire. The far table’s for people I don’t like.',
  'First mug’s the same price as the last. Count them yourself.',
  'You look like you’ve walked a long way. Start with the pottage.',
  'We don’t water it. Much.',
]

/** Beds and stabling, by house: what a night costs, in farthings. */
const LODGING: { name: string; cost: number; house: [number, number] }[] = [
  { name: 'A place on the floor by the fire', cost: 2, house: [0, 1] },
  { name: 'A bed in the common room', cost: 4, house: [1, 2] },
  { name: 'A shared chamber, by the bed', cost: 8, house: [1, 3] },
  { name: 'A chamber to yourself', cost: 16, house: [2, 3] },
  { name: 'The best chamber, with a fire and a bath', cost: 40, house: [3, 3] },
  { name: 'Stabling and hay for a horse', cost: 6, house: [1, 3] },
]

/** Would this house serve it today? */
export function served(d: Dish, c: MenuChoices): boolean {
  if (c.house < d.house[0] || c.house > d.house[1]) return false
  if (c.fishDay && d.flesh) return false
  if (c.season && d.when && !d.when.includes(c.season)) return false
  const fare = KITCHEN_FARE[c.kitchen]
  return !fare || d.fare === 'c' || d.fare === fare
}

/** One of the list, the heavier the likelier. */
function weighted<T>(xs: T[], weight: (x: T) => number, rnd: Rnd): T | undefined {
  const total = xs.reduce((n, x) => n + weight(x), 0)
  let at = rnd() * total
  for (const x of xs) {
    at -= weight(x)
    if (at < 0) return x
  }
  return xs[xs.length - 1]
}

/**
 * Today's menu. `keep`: lines of the last menu that stay whatever is chosen now (the GM ticked them);
 * the rest is rolled again around them. Ale is always on the board.
 */
export function rollMenu(choices: MenuChoices, { keep = [], rnd = Math.random }: { keep?: MenuPick[]; rnd?: Rnd } = {}): Menu {
  const kept = keep.filter((p) => dishById(p.id))
  const picks: MenuPick[] = [...kept]
  const has = (id: string) => picks.some((p) => p.id === id)
  if (!has(ALE)) picks.push({ id: ALE })
  const fare = KITCHEN_FARE[choices.kitchen]
  const board = { ...BOARD[choices.house] }
  // On a fish day the spit is cold: what would have been roasts is fish.
  if (choices.fishDay) {
    board.fish += board.meat
    board.meat = 0
  }
  for (const course of COURSES) {
    let want = board[course] - picks.filter((p) => dishById(p.id)!.course === course).length
    while (want-- > 0) {
      // Never the same dish twice under its English and its French name.
      const pool = DISHES.filter((d) => d.course === course && !has(d.id) && !twinsOf(d.id).some(has) && served(d, choices))
      // A kitchen cooks mostly its own dishes, with some of what everyone eats.
      const next = weighted(pool, (d) => (fare && d.fare === fare && fare !== 'c' ? 3 : 1), rnd)
      if (!next) break
      picks.push({ id: next.id })
    }
  }
  const fresh = picks.filter((p) => !kept.includes(p) && p.id !== ALE)
  if (choices.house >= 1) {
    if (!picks.some((p) => p.special)) {
      const proud = fresh.filter((p) => ['meat', 'pie', 'fish'].includes(dishById(p.id)!.course))
      const one = proud[Math.floor(rnd() * proud.length)]
      if (one) one.special = true
    }
    if (!picks.some((p) => p.out) && rnd() < 0.5) {
      const gone = fresh.filter((p) => !p.special && !['bread', 'drink'].includes(dishById(p.id)!.course))
      // Never the only thing in the pot.
      const pots = picks.filter((p) => dishById(p.id)!.course === 'pottage')
      const can = gone.filter((p) => dishById(p.id)!.course !== 'pottage' || pots.length > 1)
      const one = can[Math.floor(rnd() * can.length)]
      if (one) one.out = NONE_TODAY[Math.floor(rnd() * NONE_TODAY.length)]
    }
  }
  return { choices, picks, host: HOST_SAYS[Math.floor(rnd() * HOST_SAYS.length)] }
}

const IN_CP: Record<string, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 }

/**
 * A price in farthings as this world writes it: one number and one coin, never less than 1. With
 * copper, silver and gold a round sum is written in the bigger coin ("1 sp", not "10 cp") and
 * anything from 30 up climbs to the next coin ("27 cp", "3 sp", "4 gp"); any other coin is counted
 * in itself.
 */
export function priceText(cost: number, coins: MenuCoins, dearness: Dearness = 'fair'): string {
  const of = (cost / ALE_COST) * coins.ale * DEAR_BY[dearness]
  const worth = IN_CP[coinKey(coins.coin)]
  if (!worth) return `${Math.max(1, Math.round(of)).toLocaleString('en')} ${coins.coin}`
  const cp = Math.max(1, Math.round(of * worth))
  if (cp < 30 && cp % 10) return `${cp} cp`
  const sp = Math.round(cp / 10)
  if (sp < 30 && sp % 10) return `${sp} sp`
  return `${Math.round(sp / 10).toLocaleString('en')} gp`
}

export interface MenuLine extends Dish {
  price: string
  special?: true
  out?: string
}

/** The menu's lines in the order of a meal, each with its price. */
export function menuLines(menu: Menu, coins: MenuCoins): MenuLine[] {
  const lines: MenuLine[] = []
  for (const p of menu.picks) {
    const d = dishById(p.id)
    if (d) lines.push({ ...d, price: priceText(d.cost, coins, menu.choices.prices), ...(p.special ? { special: true as const } : {}), ...(p.out ? { out: p.out } : {}) })
  }
  return lines.sort((a, b) => COURSES.indexOf(a.course) - COURSES.indexOf(b.course))
}

/** What a night costs at this house. */
export function lodging(menu: Menu, coins: MenuCoins): { name: string; price: string }[] {
  const h = menu.choices.house
  return LODGING.filter((l) => h >= l.house[0] && h <= l.house[1]).map((l) => ({ name: l.name, price: priceText(l.cost, coins, menu.choices.prices) }))
}

/** Where the GM's note sends them for the real recipe. Only ever a link: nothing is read from there. */
export const recipeSearch = (word: string) => `https://www.medievalcookery.com/search/search.html?term=${encodeURIComponent(word)}&file=all`

const whole = (l: MenuLine) => `**${l.name}**${l.unit ? `, ${l.unit}` : ''}: ${l.says}.`

/**
 * The menu as a "### Menu" section for the inn's page: the lines players read, then a note for the
 * GM alone with where the old dishes' real recipes are.
 */
export function menuMarkdown(menu: Menu, coins: MenuCoins): string {
  const lines = menuLines(menu, coins)
  const proud = lines.find((l) => l.special && !l.out)
  const out: string[] = ['### Menu']
  if (proud) out.push(`*Today the cook is proud of the ${proud.name.replace(/^The /, '')}.*`)
  for (const course of COURSES) {
    const mine = lines.filter((l) => l.course === course)
    if (!mine.length) continue
    out.push(`**${COURSE_NAMES[course]}**\n${mine.map((l) => (l.out ? `- **${l.name}**: none today (${l.out}).` : `- ${whole(l)} *${l.price}*`)).join('\n')}`)
  }
  const beds = lodging(menu, coins)
  if (beds.length) out.push(`**A night here**\n${beds.map((b) => `- ${b.name}: *${b.price}*`).join('\n')}`)
  out.push(`> “${menu.host}”`)
  const old = lines.filter((l) => l.find)
  if (old.length)
    out.push(
      `:::gm\n**The real dishes.** ${old.length === 1 ? 'One of these is' : 'Some of these are'} named in cookbooks of the 1300s and 1400s. Look for the recipe at Medieval Cookery: ${old.map((l) => `[${l.name}](${recipeSearch(l.find!)})`).join(', ')}.\n:::`,
    )
  return out.join('\n\n')
}

/**
 * A page's text with its Menu section swapped for this one, or with the menu added at the end.
 *
 * The section is the "Menu" heading and everything down to the next heading of its own level or
 * above. Secret passages are read exactly as the page reads them (`readOpener`/`CLOSER`, the depth
 * count of `splitSecrets` in src/secretText.ts): only a heading outside every passage counts, so a
 * cut never opens a passage or closes one, and a Menu heading written inside a passage is left alone.
 * A passage left open inside the section runs to the end of the page, and so does the section.
 */
export function withMenu(body: string, menu: string): string {
  const lines = body.split(/\r\n?|\n/)
  let depth = 0
  let at = -1
  let level = 0
  let end = lines.length
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const opener = readOpener(line)
    if (depth > 0) {
      if (CLOSER.test(line)) depth--
      else if (opener && opener.one === undefined) depth++
      continue
    }
    if (opener) {
      if (opener.one === undefined) depth = 1
      continue
    }
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/)
    if (!heading) continue
    if (at < 0) {
      if (/^menu$/i.test(heading[2])) {
        at = i
        level = heading[1].length
      }
    } else if (heading[1].length <= level) {
      end = i
      break
    }
  }
  if (at < 0) return `${body.trim()}${body.trim() ? '\n\n' : ''}${menu}`
  const before = lines.slice(0, at).join('\n').trim()
  const after = lines.slice(end).join('\n').trim()
  return [before, menu, after].filter(Boolean).join('\n\n')
}

/** The menu as things to buy: what is on today (never a bed, never what there is none of). */
export function menuItems(menu: Menu, coins: MenuCoins): { name: string; price: string; summary: string; quantity: number }[] {
  return menuLines(menu, coins)
    .filter((l) => !l.out)
    .map((l) => ({
      name: l.name,
      price: l.price,
      summary: `${l.unit ? `${l.unit[0].toUpperCase()}${l.unit.slice(1)}. ` : ''}${l.says[0].toUpperCase()}${l.says.slice(1)}.`,
      quantity: l.course === 'drink' || l.course === 'bread' ? 24 : 8,
    }))
}
