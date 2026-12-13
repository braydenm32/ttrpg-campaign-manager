import { db, type GmScreen, type MasterPin } from './db'

/**
 * The master screen's PIN (src/masterScreen.tsx, src/gmCorner.tsx): the GM sets it in World settings, and
 * it opens the GM corner on the screen in the middle of the table. It is kept in the world's gmScreen
 * (GmScreen.masterPin), which player_view never sends, and never as the digits: only a random salt and
 * the SHA-256 of the salt and the digits (crypto.subtle), so a backup file doesn't show it. Wrong tries
 * are counted on the device that is tried (localStorage, never in the world): five wrong in a row and
 * the pad waits 30 seconds, and each five more wrong after that 1, 2 and then 5 minutes (5 minutes from
 * then on); a right PIN starts again from nothing.
 */

export const PIN_SHORTEST = 4
export const PIN_LONGEST = 8
/** Wrong tries in a row before the pad waits. */
export const MOST_WRONG = 5
/** How long the pad waits the first time MOST_WRONG wrong tries are made in a row, then each MOST_WRONG more: the last from then on. */
export const WAITS = [30_000, 60_000, 120_000, 300_000] as const
/** The first wait. */
export const WAIT_FOR = WAITS[0]
/** How long the pad waits the `n`th time (1: the first) MOST_WRONG wrong tries have been made since the last right PIN. */
export const waitFor = (n: number) => WAITS[Math.min(Math.max(1, Math.floor(n)), WAITS.length) - 1]
/** A wait in words: "30 seconds", "1 minute", "5 minutes". */
export const waitWords = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} seconds` : ms === 60_000 ? '1 minute' : `${Math.round(ms / 60_000)} minutes`)

/** Whether these are digits a PIN may be: 4 to 8 of them, nothing else. */
export const pinShape = (digits: string) => new RegExp(`^[0-9]{${PIN_SHORTEST},${PIN_LONGEST}}$`).test(digits)

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** The SHA-256 of the salt and the digits, in hex. */
async function hashOf(salt: string, digits: string) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${digits}`)))
}

/** A PIN as it is kept: a new random salt each time it is set, and the hash. */
export async function makePin(digits: string): Promise<MasterPin> {
  if (!pinShape(digits)) throw new Error('A PIN is 4 to 8 digits.')
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  return { salt, hash: await hashOf(salt, digits), length: digits.length }
}

/** How many digits the PIN kept has (none: not known, and the pad asks for "Open"). */
export const pinLength = (kept: MasterPin | undefined) => (kept && typeof kept.length === 'number' && Number.isInteger(kept.length) && kept.length >= PIN_SHORTEST && kept.length <= PIN_LONGEST ? kept.length : undefined)

/** Whether the digits are the PIN kept (none kept: never). Compared in full, never stopping at the first difference. */
export async function pinMatches(kept: MasterPin | undefined, digits: string) {
  if (!kept || typeof kept.salt !== 'string' || typeof kept.hash !== 'string' || !pinShape(digits)) return false
  const got = await hashOf(kept.salt, digits)
  if (got.length !== kept.hash.length) return false
  let diff = 0
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ kept.hash.charCodeAt(i)
  return diff === 0
}

/** Whether a world has a PIN set. */
export const hasPin = (kept: MasterPin | undefined) => !!kept && typeof kept.salt === 'string' && typeof kept.hash === 'string' && !!kept.hash

/** Sets the PIN (or, with none, removes it): kept in the world's gmScreen. */
export async function setMasterPin(worldId: string, digits: string | undefined) {
  const pin = digits === undefined ? undefined : await makePin(digits)
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const gm: GmScreen = { pages: [], rolls: [], ...w.gmScreen }
      if (pin) gm.masterPin = pin
      else delete gm.masterPin
      w.gmScreen = gm
    })
}

// ---------- wrong tries, on this device ----------

/**
 * Wrong tries on this device since the last wait (or the last right PIN), how many times the pad has
 * waited since the last right PIN (`waits`, none: not yet), and until when it waits now (none: it doesn't).
 */
export interface Tries {
  wrong: number
  waits?: number
  until?: number
}

/**
 * After a try: a right one starts again from nothing; a wrong one counts, and each fifth makes the pad
 * wait (30 seconds, then 1, 2 and 5 minutes, waitFor) and starts the count of five again.
 */
export function afterTry(t: Tries, right: boolean, now = Date.now()): Tries {
  if (right) return { wrong: 0 }
  const wrong = t.wrong + 1
  const was = t.waits ?? 0
  if (wrong < MOST_WRONG) return { wrong, ...(was ? { waits: was } : {}) }
  const waits = was + 1
  return { wrong: 0, waits, until: now + waitFor(waits) }
}

/** How long the pad will wait after the next MOST_WRONG wrong tries in a row. */
export const nextWait = (t: Tries) => waitFor((t.waits ?? 0) + 1)

/** How long the pad still waits, in milliseconds (0: it doesn't). */
export const waitLeft = (t: Tries, now = Date.now()) => (t.until && t.until > now ? t.until - now : 0)

const triesKey = (worldId: string) => `atlas.masterPinTries.${worldId}`
const memory = new Map<string, Tries>()

/** This device's count for a world (read with care: anything odd is no count). */
export function triesHere(worldId: string): Tries {
  try {
    const raw = localStorage.getItem(triesKey(worldId))
    if (raw) {
      const o = JSON.parse(raw) as { wrong?: unknown; waits?: unknown; until?: unknown }
      const wrong = typeof o.wrong === 'number' && Number.isInteger(o.wrong) && o.wrong >= 0 && o.wrong < MOST_WRONG ? o.wrong : 0
      // (anything odd counts as the most there can be: storage turned strange never makes the pad wait less)
      const waits = o.waits === undefined ? 0 : typeof o.waits === 'number' && Number.isInteger(o.waits) && o.waits >= 0 ? Math.min(o.waits, 1000) : WAITS.length
      // (a wait longer than its own from now can only be a clock put back: it waits that long at most)
      const until = typeof o.until === 'number' && Number.isFinite(o.until) ? Math.min(o.until, Date.now() + waitFor(waits)) : undefined
      return { wrong, ...(waits ? { waits } : {}), ...(until ? { until } : {}) }
    }
    return { wrong: 0 }
  } catch {
    return memory.get(worldId) ?? { wrong: 0 }
  }
}

export function keepTries(worldId: string, t: Tries) {
  memory.set(worldId, t)
  try {
    if (!t.wrong && !t.until && !t.waits) localStorage.removeItem(triesKey(worldId))
    else localStorage.setItem(triesKey(worldId), JSON.stringify(t))
  } catch {
    // Storage blocked: this page remembers.
  }
}
