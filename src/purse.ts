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
 * still readPrice's, which the server's buy_item reads the same way: change those two together.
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

/** "25 gp" → 25 of gp; "1,200 gold" → 1200 of gold. A price with no coin named is in gp. Unreadable prices give nothing. */
export function readPrice(text: string): { amount: number; coin: string } | undefined {
  const m = text.match(/(\d[\d,]*(?:\.\d+)?)\s*([a-zA-Z][a-zA-Z ]*)?/)
  if (!m) return
  const amount = Number(m[1].replace(/,/g, ''))
  if (!amount || !Number.isFinite(amount)) return
  const coin = (m[2] ?? 'gp').trim().replace(/\s+(each|apiece)$/i, '') || 'gp'
  return { amount, coin }
}
