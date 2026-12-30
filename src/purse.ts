import { db, type World } from './db'

type Coin = { name: string; amount: number }

/** Names that mean the same coin: "Silver" and "sp" are one line in the purse, not two. */
const SAME_COIN: Record<string, string> = {
  platinum: 'pp',
  'platinum pieces': 'pp',
  gold: 'gp',
  'gold pieces': 'gp',
  electrum: 'ep',
  'electrum pieces': 'ep',
  silver: 'sp',
  'silver pieces': 'sp',
  copper: 'cp',
  'copper pieces': 'cp',
}

/** Which coin a name is, ignoring case and the long spellings. */
export const coinKey = (name: string) => {
  const n = name.trim().toLowerCase()
  return SAME_COIN[n] ?? n
}

/**
 * The purse with one line per coin: lines that name the same coin are added together, under the
 * name with the most in it (so "sp 152" and "Silver 0" become "sp 152"). The order is kept.
 */
export function tidyPurse(purse: readonly Coin[] | undefined): Coin[] {
  const out: Coin[] = []
  const best = new Map<string, number>()
  for (const c of purse ?? []) {
    const key = coinKey(c.name)
    const have = out.find((x) => coinKey(x.name) === key)
    if (!have) {
      out.push({ ...c })
      best.set(key, c.amount)
      continue
    }
    if (Math.abs(c.amount) > Math.abs(best.get(key) ?? 0)) {
      have.name = c.name
      best.set(key, c.amount)
    }
    have.amount += c.amount
  }
  return out
}

/** What a purse holds, in words: "12 sp, 10 cp", or "nothing". */
export const purseWords = (purse: readonly Coin[]) => purse.filter((c) => c.amount).map((c) => `${c.amount} ${c.name}`).join(', ') || 'nothing'

/** Money to two places, so 1 less 0.9 is 0.1 and not 0.09999999999999998 (CODE-8). */
const twoPlaces = (n: number) => Math.round(n * 100) / 100

/**
 * A number as people write one: "1,250", "1 250" and "1250" are 1250; "2.5" and "2,5" are 2.5 (a comma
 * with three digits after it parts thousands, with one or two it is a decimal comma). Undefined when it
 * is no number, or empty. For the purse and quest rewards, which only the app reads; a shop's price is
 * readPrices', which the server reads the same way.
 */
export function readAmount(text: string): number | undefined {
  const t = text.trim().replace(/[\u00a0\u202f]/g, ' ').replace(/^[−–]/, '-')
  if (!/^[-+]?\d/.test(t)) return undefined
  const whole = t.replace(/(\d)[ ,](?=\d{3}(?!\d))/g, '$1')
  const plain = whole.replace(/^([-+]?\d+),(\d{1,2})$/, '$1.$2')
  const n = /^[-+]?\d+(\.\d+)?$/.test(plain) ? Number(plain) : NaN
  return Number.isFinite(n) ? twoPlaces(n) : undefined
}

/** Reads "50 gp", "2.5 gp", "1 500 gp" or "100 gp, 20 sp" out of a reward's text, for the purse (CAMPAIGN-3). */
export function coinsIn(text: string) {
  return [...text.matchAll(/(?<![\d.,])(\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)\s*(pp|gp|ep|sp|cp|gold|silver|copper)\b/gi)].map((m) => ({
    amount: readAmount(m[1]) ?? 0,
    name: ({ gold: 'gp', silver: 'sp', copper: 'cp' } as Record<string, string>)[m[2].toLowerCase()] ?? m[2].toLowerCase(),
  }))
}

/** Changes the party's purse in one go, starting from what's saved, so quick taps never overwrite each other. */
export const editPurse = (worldId: string, fn: (purse: Coin[]) => Coin[]) =>
  db.worlds
    .where('id')
    .equals(worldId)
    .modify((w: World) => {
      w.partyCoin = fn(tidyPurse(w.partyCoin)).map((c) => ({ ...c, amount: twoPlaces(c.amount) }))
      w.updatedAt = Date.now()
    })

/** Adds (or, below zero, takes out) coins, making the line if the purse doesn't have that coin yet. */
export const changeCoin = (worldId: string, name: string, delta: number) =>
  editPurse(worldId, (purse) => {
    const have = purse.find((c) => coinKey(c.name) === coinKey(name))
    if (have) have.amount += delta
    else purse.push({ name: name.trim(), amount: delta })
    return purse
  })

/** A price, coin by coin: "1 gp 5 sp" is 1 gp and 5 sp. */
export type Money = { amount: number; coin: string }

/** "1 gp, 5 sp" */
export const moneyWords = (price: readonly Money[]) => price.map((p) => `${p.amount} ${p.coin}`).join(', ')

const COIN = '(?:pp|gp|ep|sp|cp|platinum|gold|electrum|silver|copper)'
const KNOWN = new RegExp(`^${COIN}(?: pieces?)?$`, 'i')
/** Words that end a coin's name: "5 gp per night", "2 gp each", "10 gp for the lot". */
const ENDS = new Set(['each', 'apiece', 'per', 'a', 'an', 'for', 'with', 'and', 'plus', 'or'])

/**
 * A price as people write one, every coin of it: "25 gp", "2,5 gp" (2.5), "1,200 gold" and "1 200 gold"
 * (1200), "1 gp 5 sp" and "1 gp, 5 sp" (both coins), "5 gp per night" (5 gp), "3 crowns" (a coin of the
 * GM's own); a number alone is gp. A comma or a space with three digits after it parts thousands, a comma
 * with one or two is a decimal comma. Nothing for a price that could be read two ways ("5 gp or 60 sp",
 * "10-15 gp", "1.500 gp", "2 gp (was 5 gp)"): asking the GM is better than the wrong coin leaving the purse.
 *
 * The server reads a price the same way (public.read_price, 20261230140001_shop_prices.sql) and refuses to
 * sell when the two disagree: change them together. `supabase/tests/prices.json` is the list both are
 * tried on (tests/prices.spec.ts, supabase/tests/shop_prices.sql).
 */
export function readPrices(text: string): Money[] | undefined {
  let rest = text.replace(/[\t\r\n\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/([0-9])[ ,](?=[0-9]{3}(?![0-9]))/g, '$1')
  const at = rest.search(/[0-9]/)
  if (at < 0) return
  const before = rest.slice(0, at)
  // "-5", ".5", "1/2", or a coin named first ("gp 5"): not read, so never read wrongly.
  if (/[-.,+%/*\u00d7\u2010-\u2015\u2212] *$/.test(before) || new RegExp(`(?:^|[^a-z])${COIN}(?: pieces?)?[ :=]*$`, 'i').test(before)) return
  rest = rest.slice(at)
  const out: (Money & { known: boolean })[] = []
  for (;;) {
    const run = rest.match(/^[0-9][0-9.,]*/)![0].replace(/[.,]+$/, '')
    if (!/^[0-9]{1,9}(?:[.,][0-9]{1,2})?$/.test(run)) return
    rest = rest.slice(run.length)
    const chunk = rest.match(/^[^0-9!-/:-@[-`{-~\u00d7\u2010-\u2015\u2018-\u201f\u2026\u2212]*/)![0]
    const words = chunk.split(' ').filter(Boolean)
    const stop = words.findIndex((w) => ENDS.has(w.toLowerCase()))
    const name = (stop < 0 ? words : words.slice(0, stop)).join(' ')
    const tail = (stop < 0 ? '' : words.slice(stop).join(' ') + ' ') + rest.slice(chunk.length)
    // No coin named, and what follows makes it something else than a price: "5%", "10-15".
    if (!name && /^ *[-%*\u00b0\u00d7\u2010-\u2015\u2212]/.test(tail)) return
    out.push({ amount: Number(run.replace(',', '.')), coin: name.replace(/^([a-z]+) piece$/i, '$1 pieces') || 'gp', known: KNOWN.test(name) })
    const more = tail.match(/^[ ,;+&]*(?:(?:and|plus) +)?(?=[0-9])/i)
    if (more) {
      rest = tail.slice(more[0].length)
      if (!out.every((m) => m.known)) return
      continue
    }
    // Something else to pay that can't be counted ("and a favour"), a choice, a range, or another price further on.
    if (/^[ ,;]*(?:[+&]|(?:and|plus|or)(?![a-z]))/i.test(tail) || /^ *[-\u2010-\u2015\u2212] *[0-9]/.test(tail) || new RegExp(`[0-9] *${COIN}(?![a-z])`, 'i').test(tail)) return
    break
  }
  if (out.length > 1 && !out.every((m) => m.known)) return
  if (new Set(out.map((m) => coinKey(m.coin))).size < out.length) return
  const paid = out.filter((m) => m.amount > 0).map(({ amount, coin }) => ({ amount, coin }))
  return paid.length ? paid : undefined
}

/**
 * How a price was read before 30 December 2026: the first number and its coin, and no more ("2,5 gp" was
 * 25 gp, "1 gp 5 sp" was 1 gp). Kept only for a server that still reads prices so: a player buys there
 * only when both ways agree (buyItem in src/cloud/players.ts).
 */
export function readPriceBefore(text: string): Money | undefined {
  const m = text.match(/(\d[\d,]*(?:\.\d+)?)\s*([a-zA-Z][a-zA-Z ]*)?/)
  if (!m) return
  const amount = Number(m[1].replace(/,/g, ''))
  if (!amount || !Number.isFinite(amount)) return
  const coin = (m[2] ?? 'gp').trim().replace(/\s+(each|apiece)$/i, '') || 'gp'
  return { amount, coin }
}

/** Whether a price was read the same before and is now. */
export function readsAsBefore(text: string) {
  const now = readPrices(text)
  const was = readPriceBefore(text)
  return now?.length === 1 && !!was && now[0].amount === was.amount && coinKey(now[0].coin) === coinKey(was.coin)
}
