import type { Combatant, Entity, LecternState } from '../db'
import { hpWords, pageHp, pageHpIndex } from '../hpWords'
import { told, type Told } from './mergeLectern'
import { mergeRows } from './mergeRows'

/**
 * Every hit counted once, on however many devices (the owner's question 19). Adding up what two devices did
 * only works from the last thing both had, and a device can't always tell what that was: the cloud may have
 * taken what it sent though the answer was lost, or another device may have sent over it. So:
 *
 *  - Before a row is sent, what is being sent is noted beside it on this device (`noteSend`), with what it was
 *    worked out from: the difference between the two is what was done here.
 *  - A session goes up with a mark of whose sends it holds (`sends`: a made-up name for each device, and the
 *    number of its last send). A pull reads from it which of this device's own sends are in what came down.
 *    Those are where this device's changes start; one that isn't in it is put back in (`meet`).
 *  - A page has no such mark, because players are sent a page whole. A character's page always goes up in one
 *    request with the fight it was hit in, so the session's mark speaks for it (`pageHolds`). Any other page is
 *    known by being exactly what was sent. Where neither can tell, the lower hit points stay and the GM is told.
 *  - A character's page and their place in the fight are one number: the page counts, and the fight follows
 *    (`pairUp`).
 *  - Two devices can have the same made-up name (a copied browser profile, a phone put back from a backup). A
 *    number under this one's name that it never sent gives that away (`stranger`): the device takes a new name,
 *    and whether its own sends that were never answered are in what came down can't be told (`doubt`).
 *
 * Pure sums, no database: src/cloud/sync.ts keeps the notes, and tests/three-devices.spec.ts plays a thousand
 * nights with it.
 */

export type Row = Record<string, unknown>
/** Which sends a session holds: the number of each device's last one. */
export type Sends = Record<string, number>

/** Something this device sent, or was about to when it last heard from itself. */
export interface OwnSend {
  /** Its number: the time, always higher than the one before. */
  n: number
  /** This device's made-up name when it sent it. */
  by: string
  at: number
  /** The fingerprint of what was sent. */
  hash: string
  /** What it was worked out from (none: the cloud had never been seen to hold the row). What changed between the two was done here. */
  base?: Row
  sent: Row
  /** A page's: the session it went up with, in one request. */
  with?: string
  /** Sent under a name another device turned out to have too: a higher number under it says nothing of this one. */
  doubt?: true
}

/** The part of a row's sync note (SyncMeta in src/db.ts) this file reads and writes. */
export interface Agreed {
  /** The cloud's copy as last seen. */
  base?: Row
  /** The mark that came with it (a session's). */
  sends?: Sends
  /** The number of this device's last send that is in `base`. */
  upto?: number
  own?: OwnSend[]
}

/** How long what was sent is kept, once it has been seen in the cloud (another device can still send over it) or not (it can still arrive). */
const KEEP = 10 * 60_000
const KEEP_IN = 8
const KEEP_OUT = 12
/** Marks of devices not heard of for this long are dropped from a session. */
const FORGET = 60 * 86_400_000

const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)

/** The session as it is kept, and the mark it came with, apart. */
export function takeMark(data: Row): { data: Row; sends: Sends } {
  const { sends, ...rest } = data
  if (!('sends' in data)) return { data, sends: {} }
  return { data: rest, sends: isRow(sends) ? (Object.fromEntries(Object.entries(sends).filter(([, n]) => typeof n === 'number' && Number.isFinite(n))) as Sends) : {} }
}

/** Where this device's changes that were never sent start: what it last sent, or what the cloud last had. */
export function startOf(meta: Agreed): Row | undefined {
  const last = meta.own?.at(-1)
  return last && last.n > (meta.upto ?? 0) ? last.sent : meta.base
}

/** What is worth keeping of a send already in the cloud, in case another device sends over it: what goes on in play. */
function inPlay(row: Row | undefined): Row | undefined {
  if (!row) return undefined
  return Object.fromEntries(['lectern', 'happened', 'fields'].filter((k) => k in row).map((k) => [k, row[k]]))
}

/**
 * A note without the sends that have been in the cloud longer than another device could still send over them. They
 * go when that row is next sent or comes down (`tidy`), but after the last session of the night neither happens, and
 * each is a copy of the whole fight. What never got an answer stays as it is. The same note back: nothing to drop.
 */
export function letGo<M extends Agreed>(meta: M, now: number): M {
  const own = meta.own?.filter((s) => s.n > (meta.upto ?? 0) || now - s.at < KEEP)
  if (!own || own.length === meta.own!.length) return meta
  const { own: _own, ...rest } = meta
  return own.length ? { ...meta, own } : (rest as M)
}

/**
 * Whether the mark on a session that came down has a number under the name `by` that this device never sent: some
 * other device has that name too. (Lower than the last one known to be there tells nothing: then another device sent
 * an older copy over it.)
 */
export function stranger(meta: Agreed | undefined, by: string, sends: Sends | undefined): boolean {
  const n = sends?.[by] ?? 0
  return n > Math.max(meta?.sends?.[by] ?? 0, meta?.upto ?? 0) && !meta?.own?.some((s) => s.by === by && s.n === n)
}

/** The sends still worth remembering. One let go that never arrived becomes part of the next, or of what is still to send. */
function tidy(own: OwnSend[], upto: number, now: number): OwnSend[] | undefined {
  const there = own.filter((s) => s.n <= upto && now - s.at < KEEP).slice(-KEEP_IN)
  const waiting = own.filter((s) => s.n > upto)
  while (waiting.length && (now - waiting[0].at >= KEEP || waiting.length > KEEP_OUT)) {
    const [gone] = waiting.splice(0, 1)
    if (waiting.length) waiting[0] = { ...waiting[0], base: gone.base }
  }
  const out = [...there.map((s) => ({ ...s, base: inPlay(s.base), sent: inPlay(s.sent)! })), ...waiting]
  return out.length ? out : undefined
}

/** One row about to be sent: its note, what is sent and its fingerprint (and, for a character's page, the session it goes with). */
export interface Going<M extends Agreed = Agreed> {
  meta: M
  sent: Row
  hash: string
  with?: string
}

/**
 * Notes what is about to be sent, in one request, so a session's mark and its characters' pages have one
 * number. The very same thing sent again (the line was down) is the same send. Gives back the notes to keep.
 */
export function noteSend<M extends Agreed>(going: Going<M>[], by: string, now: number): { metas: M[]; n: number; again: boolean } {
  const lastOf = (g: Going) => g.meta.own?.at(-1)
  const first = going[0] && lastOf(going[0])
  const again = !!first && going.every((g) => {
    const last = lastOf(g)
    return last && last.n === first.n && last.n > (g.meta.upto ?? 0) && last.hash === g.hash && last.by === by && last.with === g.with
  })
  if (again) return { metas: going.map((g) => g.meta), n: first.n, again }
  const n = Math.max(now, ...going.map((g) => Math.max(lastOf(g)?.n ?? 0, g.meta.upto ?? 0, g.meta.sends?.[by] ?? 0) + 1))
  return { n, again, metas: going.map((g) => ({ ...g.meta, own: [...(g.meta.own ?? []), { n, by, at: now, hash: g.hash, base: startOf(g.meta), sent: g.sent, ...(g.with ? { with: g.with } : {}) }] })) }
}

/** The mark a session goes up with: every send in the copy it was built on, and this one. */
export const markOf = (meta: Agreed, by: string, n: number): Sends => ({ ...Object.fromEntries(Object.entries(meta.sends ?? {}).filter(([, at]) => n - at < FORGET)), [by]: n })

/** The cloud said no: it doesn't have it, and what was done here is still to send. */
export const refused = <M extends Agreed>(meta: M, n: number): M => ({ ...meta, own: meta.own?.some((s) => s.n !== n) ? meta.own.filter((s) => s.n !== n) : undefined })

/** The answer came: the cloud has it. `keep` holds on to it for a while, in case another device sends over it. */
export function answered(meta: Agreed, n: number, sent: Row, sends: Sends | undefined, keep: boolean, now: number): Agreed {
  return { base: sent, sends, upto: n, own: tidy((meta.own ?? []).filter((s) => s.n > n || keep), n, now) }
}

export interface Met {
  /** What this device has now: what came down with everything done here that wasn't in it. */
  merged: Row
  clashed: string[]
  /** Nothing to start from: the cloud's copy was never seen here, so this device's own stands. */
  apart?: boolean
  /** What to remember. */
  note: Agreed
}

/**
 * Something came down while this device may have changed the same row. `holds` says whether a send of this
 * device's is in it (true for one means every earlier one is too; undefined, it can't be told: not in it, as
 * far as anything but hit points goes).
 */
export function meet(table: string, meta: Agreed, mine: Row, theirs: Row, sends: Sends | undefined, holds: (s: OwnSend) => boolean | undefined, now: number, say: Told = told()): Met {
  const own = meta.own ?? []
  let has = -1
  own.forEach((s, i) => holds(s) && (has = i))
  const start = startOf(meta)
  const upto = has >= 0 ? own[has].n : own.length ? own[0].n - 1 : (meta.upto ?? 0)
  const clashed = new Set<string>()
  const lacking = own.slice(has + 1)
  if (!start || lacking.some((s) => !s.base)) return { merged: mine, clashed: [], apart: true, note: { ...meta } }
  let now_ = theirs
  const again: OwnSend[] = []
  const put = (base: Row, to: Row) => {
    const m = mergeRows(base, to, now_, table, say)
    m.clashed.forEach((k) => clashed.add(k))
    return m.merged
  }
  // Put back in order, each from what it was worked out from: what it holds of other devices is not counted again.
  for (const s of lacking) {
    const next = put(s.base!, s.sent)
    again.push({ ...s, base: now_, sent: next })
    now_ = next
  }
  const merged = put(start, mine)
  return { merged, clashed: [...clashed], note: { base: theirs, sends, upto, own: tidy([...own.slice(0, has + 1), ...again], upto, now) } }
}

// ---------- a character's page ----------

const lecternOf = (s: Row | undefined) => (isRow(s?.lectern) ? (s.lectern as unknown as LecternState) : undefined)
const fightersOf = (s: Row | undefined): Combatant[] => {
  const list = lecternOf(s)?.combat?.combatants
  return Array.isArray(list) ? list.filter(isRow as (x: unknown) => x is Combatant & Row) : []
}
/** The pages of the characters in a session's fight. */
export const charactersIn = (s: Row | undefined) => [...new Set(fightersOf(s).flatMap((c) => (c.side === 'pc' && c.entityId ? [c.entityId] : [])))]
const hpOn = (page: Row | undefined) => (page && Array.isArray(page.fields) ? (pageHp(page as unknown as Entity)?.hp ?? undefined) : undefined)

/** Whether a session's mark says a send of this device's is in it. Undefined: another device has the same name, so its number may not be this device's. */
const inMark = (s: OwnSend, mark: Sends, doubt?: boolean): boolean | undefined => {
  const n = mark[s.by] ?? 0
  return n < s.n ? false : n > s.n && doubt ? undefined : true
}

/**
 * As `meet`, for a session: where it can't be told whether what was sent from here is in it (`doubt`), each fighter
 * keeps the lower hit points of the two answers, and the GM is told who to check.
 */
function meetSession(meta: Agreed, mine: Row, theirs: Row, sends: Sends, holds: (s: OwnSend) => boolean | undefined, now: number, say: Told): Met {
  const out = meet('sessions', meta, mine, theirs, sends, holds, now, say)
  if (out.apart || !(meta.own ?? []).some((s) => holds(s) === undefined)) return out
  const other = new Map(fightersOf(meet('sessions', meta, mine, theirs, sends, (s) => holds(s) ?? true, now).merged).map((c) => [c.id, c]))
  const left = (c: Combatant) => (c.hp ?? 0) + (c.tempHp ?? 0)
  const l = lecternOf(out.merged)
  if (!Array.isArray(l?.combat?.combatants)) return out
  const combatants = l.combat.combatants.map((c) => {
    const o = other.get(c.id)
    if (!o || left(o) === left(c)) return c
    say.check.add(c.name)
    return left(o) < left(c) ? { ...c, hp: o.hp, tempHp: o.tempHp } : c
  })
  return { ...out, merged: { ...out.merged, lectern: { ...l, combat: { ...l.combat, combatants } } } }
}

/**
 * Whether a character's page that came down holds something this device sent. `session` is the session it went
 * up with, as the cloud has it now.
 */
export function pageHolds(s: OwnSend, page: { hash: string; upto: number }, session?: { sends?: Sends; doubt?: (s: OwnSend) => boolean }): boolean | undefined {
  // A page carries the moment it was saved, so the same page is the same send.
  if (s.hash === page.hash) return true
  if (!s.with || !session) return undefined
  const there = inMark(s, session.sends ?? {}, session.doubt?.(s))
  if (there !== false) return there
  // Never answered, and the session it went with isn't there either: it didn't arrive. (One that was there is
  // another matter: another device has sent the session over it, and whether the page too nobody can say.)
  return s.n > page.upto ? false : undefined
}

/** As `meet`, for a page: where it can't be told whether what was sent from here is in it, the lower hit points stay and the GM is told. */
export function meetPage(meta: Agreed, mine: Row, theirs: Row, holds: (s: OwnSend) => boolean | undefined, now: number, say: Told = told()): Met {
  const out = meet('entities', meta, mine, theirs, undefined, holds, now, say)
  if (out.apart || !(meta.own ?? []).some((s) => holds(s) === undefined)) return out
  const other = meet('entities', meta, mine, theirs, undefined, (s) => holds(s) ?? true, now)
  const [a, b] = [hpOn(out.merged), hpOn(other.merged)]
  if (a === undefined || b === undefined || a === b) return out
  say.check.add(String(mine.name ?? 'A character'))
  return { ...out, merged: a < b ? out.merged : withHp(out.merged, b, undefined, now) }
}

/** A page with another number for its hit points. */
function withHp(page: Row, hp: number, max: number | null | undefined, now: number): Row {
  const e = page as unknown as Entity
  const i = pageHpIndex(e)
  const value = hpWords(e.fields[i].value, hp, max)
  if (value === e.fields[i].value) return page
  return { ...page, fields: e.fields.map((f, k) => (k === i ? { ...f, value } : f)), updatedAt: Math.max(now, Number(page.updatedAt ?? 0) + 1) }
}

/** A session or a page as this device had it, as the cloud last had it, as it has it now, and put together. */
export interface Sides {
  mine?: Row
  base?: Row
  theirs?: Row
  merged: Row
}

/**
 * Makes the fight and its characters' pages say the same after a merge. The page is the one that counts: a hit
 * in the fight is always written on both, and a player on their phone only changes the page. What the fight adds
 * is damage that got through somebody's temporary hit points only once both devices' hits were put together
 * (`spill`): the page never knew of those. A fighter whose number was already apart from the page's on every
 * side (an old fight nobody ended) is left alone, and so is a fight kept as a scratch copy.
 */
export function pairUp(session: Sides, pages: Map<string, Sides>, spill: Told['spill'], now: number): { session: Row; pages: Map<string, Row> } {
  const changed = new Map<string, Row>()
  const l = lecternOf(session.merged)
  if (!l || l.scratchHp) return { session: session.merged, pages: changed }
  const agree = (s: Row | undefined, c: Combatant, page: Row | undefined) => {
    const hp = hpOn(page)
    return hp !== undefined && fightersOf(s).some((x) => x.id === c.id && x.hp === hp)
  }
  const one = fightersOf(session.merged).filter((c) => {
    const p = c.side === 'pc' && c.entityId ? pages.get(c.entityId) : undefined
    return p && hpOn(p.merged) !== undefined && (agree(session.mine, c, p.mine) || agree(session.base, c, p.base) || agree(session.theirs, c, p.theirs ?? p.base))
  })
  for (const c of one) {
    const more = spill.get(c.id)
    if (!more) continue
    const page = changed.get(c.entityId!) ?? pages.get(c.entityId!)!.merged
    changed.set(c.entityId!, withHp(page, Math.max(0, hpOn(page)! + more), c.maxHp, now))
  }
  const said = new Map(one.map((c) => [c.id, pageHp((changed.get(c.entityId!) ?? pages.get(c.entityId!)!.merged) as unknown as Entity)!]))
  const combatants = l.combat.combatants.map((c) => {
    const page = said.get(c.id)
    if (!page || page.hp === null || page.hp === c.hp) return c
    return { ...c, hp: page.hp, ...(page.max !== null && (page.max !== page.hp || c.maxHp == null) ? { maxHp: page.max } : {}) }
  })
  if (combatants.every((c, i) => c === l.combat.combatants[i])) return { session: session.merged, pages: changed }
  return { session: { ...session.merged, lectern: { ...l, combat: { ...l.combat, combatants } } }, pages: changed }
}

/** One session or page as it is on this device, what is noted of it, and what came down of it (if anything did). */
export interface Meeting {
  id: string
  mine?: Row
  meta?: Agreed
  news?: { data: Row; hash: string; sends?: Sends }
}
export interface Settled {
  row: Row
  clashed: string[]
  apart?: boolean
  /** What to remember, when something came down. */
  note?: Agreed
}

/**
 * Sessions and the pages of the characters in their fights, all that came down of them at once: each is put
 * together with what was done here, and then the fight and the pages are made to agree. The caller keeps
 * them in one write, so nothing on this device ever sees one without the other (a Lectern that did would copy
 * the one onto the other, and a hit would count twice).
 */
export function meetFight(sessions: Meeting[], pages: Meeting[], now: number, say: Told = told()): Map<string, Settled> {
  const out = new Map<string, Settled>()
  const spills = new Map<string, Told['spill']>()
  /** The numbers of a session's own sends that can't be told to be in it (`doubt`). */
  const doubted = new Map<string, Set<number>>()
  for (const s of sessions) {
    if (!s.news) out.set(s.id, { row: s.mine!, clashed: [] })
    else if (!s.mine) out.set(s.id, { row: s.news.data, clashed: [], note: { base: s.news.data, sends: s.news.sends } })
    else {
      const mark = s.news.sends ?? {}
      const heard: Told = { spill: new Map(), check: say.check, layers: say.layers }
      const meta = { ...s.meta, own: s.meta?.own?.map((x) => (!x.doubt && x.n < (mark[x.by] ?? 0) && stranger(s.meta, x.by, mark) ? { ...x, doubt: true as const } : x)) }
      doubted.set(s.id, new Set(meta.own?.flatMap((x) => (x.doubt ? [x.n] : []))))
      const m = meetSession(meta, s.mine, s.news.data, mark, (x) => inMark(x, mark, x.doubt), now, heard)
      out.set(s.id, { row: m.merged, clashed: m.clashed, apart: m.apart, note: m.note })
      if (!m.apart) spills.set(s.id, heard.spill)
    }
  }
  /** A session as the cloud has it now. */
  const inCloud = (id: string | undefined) => {
    const s = sessions.find((x) => x.id === id)
    return s && { sends: s.news ? s.news.sends : s.meta?.sends, doubt: (x: OwnSend) => !!x.doubt || !!doubted.get(s.id)?.has(x.n) || !!s.meta?.own?.some((o) => o.doubt && o.n === x.n) || (!!s.news && stranger(s.meta, x.by, s.news.sends)) }
  }
  for (const p of pages) {
    if (!p.news) out.set(p.id, { row: p.mine!, clashed: [] })
    else if (!p.mine) out.set(p.id, { row: p.news.data, clashed: [], note: { base: p.news.data } })
    else {
      const page = { hash: p.news.hash, upto: p.meta?.upto ?? 0 }
      const m = meetPage(p.meta ?? {}, p.mine, p.news.data, (x) => pageHolds(x, page, inCloud(x.with)), now, say)
      out.set(p.id, { row: m.merged, clashed: m.clashed, apart: m.apart, note: m.note })
    }
  }
  for (const s of sessions) {
    const sides = new Map(pages.map((p) => [p.id, { mine: p.mine, base: p.meta?.base, theirs: p.news?.data, merged: out.get(p.id)!.row }]))
    const at = out.get(s.id)!
    const paired = pairUp({ mine: s.mine, base: s.meta?.base, theirs: s.news?.data, merged: at.row }, sides, spills.get(s.id) ?? new Map(), now)
    at.row = paired.session
    for (const [id, row] of paired.pages) out.get(id)!.row = row
  }
  return out
}
