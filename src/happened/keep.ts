/**
 * “Something happened…”: the writes. Recording one change (the page's status or holder or name,
 * an event on the timeline) with ONE Undo that puts back every row it changed and only those; a
 * card's Use this, Leave it, Leave the rest and Tell players now, each with an Undo of its own. What
 * is kept is the GM's own note, gmScreen.happened (ids and fingerprints only, never a quote).
 */
import { blankEntity, db, saveEntity, type CalDate, type Campaign, type Detail, type Entity, type HappenedNote, type Pin, type Session, type World } from '../db'
import { renameLinks, renamePins, secretNamesInPlain } from '../links'
import { ageOfDate } from '../timelineScale'
import { toDays } from '../calendar'
import { withBelow } from '../nesting'
import { addHappened, timedLine } from '../sessions'
import { takeLine } from '../inPlay'
import { swapText } from '../ai/contradictionFixes'
import { eventName, lineHash, pageOpen, replaceAside, statusOf, swapAsideIn, textLines, waitingAsides, withAside, type Found, type HappenedKind } from './sums'

/* ———————— The GM's note ———————— */

const ids = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string' && y.length <= 200).slice(0, 2000) : [])
const byIds = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined
  const out: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(x)) {
    const list = ids(v)
    if (list.length) out[k] = list
  }
  return Object.keys(out).length ? out : undefined
}
const KINDS = new Set(['died', 'captured', 'destroyed', 'hands', 'renamed', 'moved'])
/** The details a note may lock and later unlock: the ones `recordHappened` writes. */
const LOCKS = ['held at', 'destroyed']

export type Pending = NonNullable<HappenedNote['pending']>
const cleanPending = (w: Pending): Pending | undefined => {
  const out = Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)) as Pending
  return Object.keys(out).length ? out : undefined
}

/** One note as kept, cleaned (it can come from a backup or another device). */
export function cleanNote(v: unknown): HappenedNote | undefined {
  if (!v || typeof v !== 'object') return undefined
  const n = v as Record<string, unknown>
  if (typeof n.kind !== 'string' || !KINDS.has(n.kind)) return undefined
  const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.slice(0, 300) : undefined)
  const kind = n.kind as HappenedKind
  const out: HappenedNote = { kind, at: typeof n.at === 'number' ? n.at : 0 }
  const to = str(n.to)
  const name = str(n.name)
  let pending: Pending | undefined
  if (n.pending && typeof n.pending === 'object' && !Array.isArray(n.pending)) {
    const w = n.pending as Record<string, unknown>
    pending = cleanPending({ status: w.status === 'dead' || w.status === 'captured' ? w.status : undefined, heldBy: str(w.heldBy), parentId: str(w.parentId), name: str(w.name) })
  } else if (n.waits === true) {
    // A note written before `pending`: what waited is read from its kind.
    const status = statusOf(kind)
    pending = cleanPending({ status, heldBy: kind === 'hands' ? to : undefined, parentId: kind === 'moved' ? to : undefined, name: kind === 'renamed' ? name : undefined })
  }
  const locked = ids(n.locked).filter((k) => LOCKS.includes(k))
  const more: Partial<HappenedNote> = {
    event: str(n.event),
    to,
    from: str(n.from),
    name: pending?.name,
    told: n.told === true || undefined,
    waits: pending ? true : undefined,
    pending,
    locked: locked.length ? locked : undefined,
    events: ids(n.events).length ? ids(n.events) : undefined,
    dealt: byIds(n.dealt),
    asides: byIds(n.asides),
    closed: ids(n.closed).length ? ids(n.closed) : undefined,
  }
  for (const [k, x] of Object.entries(more)) if (x !== undefined) (out as unknown as Record<string, unknown>)[k] = x
  return out
}

/** Every note of the world, cleaned. */
export function notesOf(world: Pick<World, 'gmScreen'> | null | undefined) {
  const out: Record<string, HappenedNote> = {}
  for (const [k, v] of Object.entries(world?.gmScreen?.happened ?? {})) {
    const n = cleanNote(v)
    if (n) out[k] = n
  }
  return out
}

/** Changes the note for one page (undefined: takes it away), dropping notes whose page is gone, in one go with the world. */
export async function changeNote(worldId: string, pageId: string, change: (now: HappenedNote | undefined) => HappenedNote | undefined) {
  await db.transaction('rw', [db.worlds, db.entities], async () => {
    const world = await db.worlds.get(worldId)
    if (!world) return
    const all = notesOf(world)
    const next = change(all[pageId])
    if (next) all[pageId] = next
    else delete all[pageId]
    const keys = Object.keys(all)
    const there = await db.entities.bulkGet(keys)
    keys.forEach((k, i) => {
      if (!there[i]) delete all[k]
    })
    const happened = Object.keys(all).length ? all : undefined
    if (JSON.stringify(happened) === JSON.stringify(world.gmScreen?.happened)) return
    await db.worlds.update(worldId, { gmScreen: { pages: [], rolls: [], ...(world.gmScreen ?? {}), happened }, updatedAt: Date.now() })
  })
}

/** Puts one page's note back as it was (an Undo), only while it is still what the write left there. */
const noteBack = (worldId: string, pageId: string, was: HappenedNote | undefined, left: HappenedNote | undefined) =>
  changeNote(worldId, pageId, (now) => (JSON.stringify(now) === JSON.stringify(left && cleanNote(left)) ? was : now))

const withDealt = (n: HappenedNote, rowId: string, keys: string[]): HappenedNote => ({ ...n, dealt: { ...(n.dealt ?? {}), [rowId]: [...new Set([...(n.dealt?.[rowId] ?? []), ...keys])] } })

/* ———————— One write, and the Undo of exactly what it changed ———————— */

interface Rows {
  entities: Entity[]
  sessions: Session[]
  pins: Pin[]
  /** A new name is followed in a campaign's words and in the GM's written summaries too (renameLinks, CODE-3). */
  campaigns: Campaign[]
  summaries: string
}
const rowsOf = async (worldId: string): Promise<Rows> => ({
  entities: await db.entities.where({ worldId }).toArray(),
  sessions: await db.sessions.where({ worldId }).toArray(),
  pins: await db.pins.where({ worldId }).toArray(),
  campaigns: await db.campaigns.where({ worldId }).toArray(),
  summaries: JSON.stringify((await db.worlds.get(worldId))?.gmScreen?.campaignSummaries ?? null),
})
/** The rows the write changed: each as it was before and as the write left it. */
function changedIn<T extends { id: string }>(before: T[], after: T[]) {
  const now = new Map(after.map((r) => [r.id, JSON.stringify(r)]))
  return before.filter((r) => now.get(r.id) !== JSON.stringify(r)).map((r) => ({ was: r, left: now.get(r.id) }))
}
type Back = {
  entities: { was: Entity; left?: string }[]
  sessions: { was: Session; left?: string }[]
  pins: { was: Pin; left?: string }[]
  campaigns: { was: Campaign; left?: string }[]
  /** The GM's written summaries, when the write changed them: as they were and as it left them. */
  summaries?: { worldId: string; was: string; left: string }
  made: { id: string; left: string }[]
}

/**
 * Runs one write in a single transaction that reads the world's rows before and after it, so what
 * the Undo puts back is exactly what this write changed: nothing another tab, a cloud pull or the
 * party's sight wrote meanwhile can slip in between.
 */
async function inOneGo(worldId: string, write: () => Promise<void>): Promise<Back> {
  let back!: Back
  // (campaigns too: a rename is followed in their words, and a table left out of this list stops the whole write)
  await db.transaction('rw', [db.worlds, db.entities, db.sessions, db.pins, db.history, db.campaigns], async () => {
    const before = await rowsOf(worldId)
    await write()
    const after = await rowsOf(worldId)
    const had = new Set(before.entities.map((e) => e.id))
    back = {
      entities: changedIn(before.entities, after.entities),
      sessions: changedIn(before.sessions, after.sessions),
      pins: changedIn(before.pins, after.pins),
      campaigns: changedIn(before.campaigns, after.campaigns),
      summaries: before.summaries === after.summaries ? undefined : { worldId, was: before.summaries, left: after.summaries },
      made: after.entities.filter((e) => !had.has(e.id)).map((e) => ({ id: e.id, left: JSON.stringify(e) })),
    }
  })
  return back
}

/** The Undo: each row the write changed goes back, only while it still holds what the write left there. */
async function putBackRows(back: Back) {
  await db.transaction('rw', [db.worlds, db.entities, db.sessions, db.pins, db.history, db.campaigns], async () => {
    const same = (row: unknown, left: string | undefined) => (row === undefined ? left === undefined : JSON.stringify(row) === left)
    const now = Date.now()
    for (const r of back.campaigns) if (same(await db.campaigns.get(r.was.id), r.left)) await db.campaigns.put(r.was)
    if (back.summaries) {
      const world = await db.worlds.get(back.summaries.worldId)
      if (world?.gmScreen && JSON.stringify(world.gmScreen.campaignSummaries ?? null) === back.summaries.left)
        await db.worlds.update(world.id, { gmScreen: { ...world.gmScreen, campaignSummaries: JSON.parse(back.summaries.was) ?? undefined }, updatedAt: now })
    }
    for (const r of back.entities) if (same(await db.entities.get(r.was.id), r.left)) await saveEntity({ ...r.was, updatedAt: now })
    for (const r of back.sessions) if (same(await db.sessions.get(r.was.id), r.left)) await db.sessions.put(r.was)
    for (const r of back.pins) if (same(await db.pins.get(r.was.id), r.left)) await db.pins.put(r.was)
    for (const r of back.made) if (same(await db.entities.get(r.id), r.left)) await db.entities.delete(r.id)
  })
}

/* ———————— The event's date ———————— */

/** Where an event on `when` sits on the timeline: its date, part, age and order, as the timeline files today. */
export function eventOn(world: Pick<World, 'calendar' | 'ages'>, building: boolean, when: CalDate): Pick<Entity, 'eventWhen' | 'eventEra' | 'eventAge' | 'eventOrder'> {
  const c = world.calendar
  const age = ageOfDate({ eventWhen: when, eventEra: building ? 'pre' : 'campaign' }, world.ages, c)
  return { eventWhen: { ...when }, eventEra: age || building ? 'pre' : 'campaign', eventAge: age?.id, eventOrder: c ? toDays(c, when) : Date.now() }
}

/* ———————— Recording it ———————— */

export interface Plan {
  worldId: string
  pageId: string
  kind: HappenedKind
  /** The date picked on the world's calendar, or the words written where it has none. */
  when?: CalDate
  written?: string
  /** The date in words, for the detail “Destroyed”. */
  dateWords: string
  /** Where it happened: a place's id. */
  where?: string
  /** The new holder ('party'), place, or where they are held. */
  to?: string
  toName?: string
  newName?: string
  note: string
  /** Players are told (only for a page every player can read; the review was answered first). */
  tell: boolean
  campaignId?: string
  building: boolean
  /** The session being played: its What happened gets a line too, in this write (JOURNEYS-20). Not when a quick note there already says it. */
  sessionId?: string
}

/** A detail set to `value`, kept from players while `hold` (or while it already was); `locks`: this write locked it. */
function setDetail(fields: Detail[], key: string, value: string, to: string | undefined, hold: boolean) {
  const i = fields.findIndex((f) => f.key.trim().toLowerCase() === key.toLowerCase())
  const was = i >= 0 ? fields[i] : undefined
  const d: Detail = { key: was?.key ?? key, value, ...(to ? { to } : {}), ...(hold || was?.gm ? { gm: true } : {}) }
  return { fields: i >= 0 ? fields.map((f, j) => (j === i ? d : f)) : [...fields, d], locks: hold && !was?.gm }
}

/** What a kind of happening changes on the page: the one thing a newer happening of the same sort replaces. */
const SETS: Record<HappenedKind, keyof Pending | 'destroyed'> = { died: 'status', captured: 'status', destroyed: 'destroyed', hands: 'heldBy', moved: 'parentId', renamed: 'name' }

/** Why a page can't be filed under `to`: it is the page itself or inside it (a loop no list could draw). */
function cantMove(e: Entity, to: string | undefined, pages: Entity[]) {
  if (!to || !withBelow(e.id, pages).has(to)) return ''
  return `${pages.find((x) => x.id === to)?.name ?? 'That place'} is inside ${e.name}, so ${e.name} can’t be filed under it.`
}

/** The page with what waited for players made: its status, holder, place and name. */
function applyPending(e: Entity, w: Pending, known: boolean): Entity {
  let next = { ...e }
  if (w.status) next = { ...next, status: w.status, ...(known ? { statusKnown: true } : {}) }
  if (w.heldBy) next = { ...next, heldBy: w.heldBy }
  if (w.parentId) next = { ...next, parentId: w.parentId }
  if (w.name?.trim() && w.name.trim() !== e.name) {
    const name = w.name.trim()
    const aliases = [...new Set([...(e.aliases ?? []), e.name])].filter((a) => a.trim().toLowerCase() !== name.toLowerCase())
    next = { ...next, name, aliases }
  }
  return next
}

/**
 * The timeline event exactly as `recordHappened` saves it (its name, summary, body and date), so the
 * box's review checks the very words that go out. `renamedNow`: the page takes its new name in this
 * write (players read it and are told, or nobody reads it).
 */
export function eventOf(p: Plan, cur: Pick<Entity, 'name'>, world: Pick<World, 'calendar' | 'ages'>, renamedNow: boolean, now = Date.now()): Entity {
  const name = eventName(p.kind, cur.name, p.kind === 'renamed' ? p.newName?.trim() : p.toName)
  const event = blankEntity(p.worldId, 'event', name)
  if (p.when) Object.assign(event, eventOn(world, p.building, p.when))
  else {
    event.eventEra = p.building ? 'pre' : 'campaign'
    event.eventOrder = now
    if (p.written?.trim()) event.eventDate = p.written.trim()
  }
  if (p.where) event.parentId = p.where
  if (p.campaignId) event.campaignId = p.campaignId
  const link = renamedNow && p.newName?.trim() ? p.newName.trim() : cur.name
  event.summary = p.note.trim().replace(/\s*[\r\n]+\s*/g, ' ') || `${name}.`
  event.body = [p.note.trim(), `Involves [[${link}]].`].filter(Boolean).join('\n\n')
  event.createdAt = event.updatedAt = now
  return event
}

/** Every word of the event (and of the detail Destroyed) that its readers get: what the secret-name check reads. */
export const eventWords = (ev: Pick<Entity, 'name' | 'summary' | 'body' | 'eventDate'>, more = '') => [ev.name, ev.summary, ev.body, ev.eventDate ?? '', more].filter(Boolean).join('\n')

/**
 * The names of GM-only pages that telling would put in front of the page's readers: `words` read by
 * those who read `subject` (the subject's own name is no secret to them). One rule for the box and
 * the card.
 */
export const secretsForReaders = (words: string, subject: Entity, pages: Entity[], skip?: string) =>
  secretNamesInPlain(
    words,
    pages.filter((e) => e.id !== skip).map((e) => (e.id === subject.id && pageOpen(e) ? { ...e, visibility: 'players' as const } : e)),
  )

/** A newer happening on a page whose earlier one players weren't all told of: the earlier one's waits, asides, events and locks carried forward. */
function carried(old: HappenedNote | undefined, fresh: HappenedNote): HappenedNote {
  if (!old) return fresh
  const sets = SETS[fresh.kind]
  const same = SETS[old.kind] === sets
  const waiting: Pending = { ...(old.told ? {} : (old.pending ?? {})) }
  if (sets !== 'destroyed') delete waiting[sets]
  const pending = cleanPending({ ...waiting, ...(fresh.pending ?? {}) })
  const oldEvents = old.told ? [] : [...(old.events ?? []), ...(old.event ? [old.event] : [])]
  const events = [...new Set([...oldEvents, ...(fresh.events ?? [])])].filter((x) => x !== fresh.event)
  const locked = [...new Set([...(old.told ? [] : (old.locked ?? [])), ...(fresh.locked ?? [])])]
  const asides = old.asides
  const stillWaits = !!(!old.told && (old.pending || old.asides || oldEvents.length))
  return {
    ...fresh,
    ...(pending ? { pending, waits: true, ...(pending.name ? { name: pending.name } : {}) } : { pending: undefined, waits: undefined }),
    ...(events.length ? { events } : {}),
    ...(locked.length ? { locked } : {}),
    ...(asides ? { asides } : {}),
    // Lines already dealt with stay dealt with, unless the newer happening changes the same thing they spoke of.
    ...(!same && old.dealt ? { dealt: old.dealt } : {}),
    // Told only once nothing earlier still waits.
    told: fresh.told && !stillWaits ? true : undefined,
  }
}

/**
 * Records what happened: the page's status (or a locked detail, or its holder, place or name), one
 * event page on the timeline, and the GM's note for the cards. A page players read and weren't told
 * about keeps everything they read as it was: its status only where they aren't shown it, the new
 * details locked, its holder, place or name waiting (`pending`) until they are told. An earlier
 * happening on the same page still waiting is carried forward, so one telling tells both. Gives back
 * the Undo that puts back exactly the rows it changed and takes the event away.
 */
export async function recordHappened(p: Plan): Promise<{ undo: () => Promise<void>; event: Entity; told: boolean; waits: boolean; note: string }> {
  const now = Date.now()
  let event!: Entity
  let told = false
  let waits = false
  let renameNote = ''
  let line = ''
  let noteWas: HappenedNote | undefined
  let noteLeft: HappenedNote | undefined
  const back = await inOneGo(p.worldId, async () => {
    const world = await db.worlds.get(p.worldId)
    const cur = await db.entities.get(p.pageId)
    if (!world || !cur) throw new Error('That page is gone.')
    noteWas = notesOf(world)[p.pageId]
    if (p.kind === 'moved') {
      const why = cantMove(cur, p.to, await db.entities.where({ worldId: p.worldId }).toArray())
      if (why) throw new Error(why)
    }
    told = p.tell && pageOpen(cur)
    const hold = pageOpen(cur) && !told
    let next: Entity = structuredClone(cur)
    const pending: Pending = {}
    const locked: string[] = []
    const status = statusOf(p.kind)
    if (status) {
      // Players shown the status would see it change: it waits for them too.
      if (hold && cur.statusKnown) pending.status = status
      else {
        next.status = status
        if (told) next.statusKnown = true
      }
    }
    if (p.kind === 'captured' && p.to && p.toName) {
      const d = setDetail(next.fields, 'Held at', p.toName, p.to, hold)
      next.fields = d.fields
      if (d.locks) locked.push('held at')
    }
    if (p.kind === 'destroyed') {
      const d = setDetail(next.fields, 'Destroyed', p.dateWords || 'Yes', undefined, hold)
      next.fields = d.fields
      if (d.locks) locked.push('destroyed')
    }
    const own: Pending = p.kind === 'hands' && p.to ? { heldBy: p.to } : p.kind === 'moved' && p.to ? { parentId: p.to } : p.kind === 'renamed' && p.newName?.trim() ? { name: p.newName.trim() } : {}
    if (hold) Object.assign(pending, own)
    else next = applyPending(next, own, false)
    const renamed = next.name !== cur.name ? { before: cur, after: next } : undefined
    if (JSON.stringify(next) !== JSON.stringify(cur)) await saveEntity({ ...next, updatedAt: now })

    event = eventOf(p, cur, world, !!renamed, now)
    // Told: the event goes to whoever reads the page (every player, or those it was shown to by name).
    if (told && cur.visibility === 'players') event.visibility = 'players'
    else if (told && cur.revealedTo?.length) event.revealedTo = [...cur.revealedTo]
    await db.entities.add(event)
    // Links by name follow a new name, as a rename in the editor does; the old name stays one of its names.
    if (renamed) {
      renameNote = await renameLinks(p.worldId, renamed.before, renamed.after)
      await renamePins(p.worldId, renamed.before, renamed.after)
    }
    const w = cleanPending(pending)
    waits = !!w
    const fresh: HappenedNote = {
      kind: p.kind,
      at: now,
      event: event.id,
      ...(p.to ? { to: p.to } : {}),
      ...(p.kind === 'renamed' ? { from: cur.name } : {}),
      ...(w ? { pending: w, waits: true, ...(w.name ? { name: w.name } : {}) } : {}),
      ...(locked.length ? { locked } : {}),
      ...(told ? { told } : {}),
    }
    if (p.sessionId) {
      line = timedLine(`${event.name}${p.note.trim() ? `: ${event.summary.replace(/\.$/, '')}` : ''}.`)
      await db.sessions.where('id').equals(p.sessionId).modify((s) => addHappened(s, line))
    }
    noteLeft = carried(noteWas, fresh)
    await changeNote(p.worldId, p.pageId, () => noteLeft)
  })
  const undo = async () => {
    await putBackRows(back)
    // Something else noted since: the session stays as it is, and only this line goes.
    if (p.sessionId) await takeLine(p.sessionId, line)
    await noteBack(p.worldId, p.pageId, noteWas, noteLeft)
  }
  return { undo, event, told, waits, note: renameNote }
}

/* ———————— A card's lines ———————— */

/** Why a line can't be changed here, in plain words, or '' when it can. */
export type LineMode = 'swap' | 'aside' | 'waits'

/** How a line is changed: in place, by a GM-only passage beside it (players read it and weren't told), or not until they are. */
export function modeOf(f: Pick<Found, 'readers' | 'part'>, told: boolean): LineMode {
  if (f.readers === 'gm' || told) return 'swap'
  return f.part === 'body' && f.readers === 'players' ? 'aside' : 'waits'
}

/** The page with one line changed to `words`, worked out again against the page as it is now. */
function changedPage(e: Entity, f: Found, words: string, mode: LineMode, ours?: string): { next: Entity; newKey: string; aside?: string; replaced?: string } | { why: string } {
  const gone = { why: 'That line has changed since the card was drawn. Look at the page again.' }
  if (mode === 'waits') return { why: 'Players read this line, so it waits until you tell them.' }
  const clean = cleanWords(words)
  if (!clean) return { why: 'Write the new words first, or choose Leave it.' }
  if (f.part === 'summary') {
    if (!e.summary.includes(f.piece)) return gone
    const r = swapText(e.summary, f.piece, clean, pageOpen(e) ? 'players' : 'gm', true)
    return r.ok ? { next: { ...e, summary: r.text }, newKey: `summary:${lineHash(clean)}` } : r
  }
  if (f.part.startsWith('field:')) {
    const i = Number(f.part.slice(6))
    const d = e.fields[i]
    if (!d || d.value !== f.piece) return gone
    const fields = e.fields.slice()
    // A link stays a link while the words still hold the old ones (“none since [the name] died”).
    const keepLink = !!d.to && clean.toLowerCase().includes(d.value.trim().toLowerCase())
    const { to: _to, when: _when, ...rest } = d
    fields[i] = { ...rest, value: clean, ...(keepLink ? { to: d.to } : {}) }
    return { next: { ...e, fields }, newKey: `${f.part}:${lineHash(clean)}` }
  }
  const part = f.part as 'body' | 'gmNotes'
  const text = e[part] ?? ''
  if (mode === 'aside') {
    if (f.line.split(f.piece).length !== 2) return { why: 'That line says it more than once, so it can’t be changed here. Change the page yourself.' }
    const newLine = f.line.replace(f.piece, () => clean)
    // An earlier happening's new words (ours, never a passage the GM wrote) already wait beside it: the newer words take their place.
    const old = ours
    const out = old !== undefined ? replaceAside(text, f.line, old, newLine) : withAside(text, f.line, newLine)
    if (out === undefined) return { why: 'A GM-only passage can’t be put safely beside this line. Change the page yourself.' }
    return { next: { ...e, body: out }, newKey: `body:${lineHash(clean)}`, aside: lineHash(newLine), ...(old !== undefined ? { replaced: lineHash(old) } : {}) }
  }
  const r = swapText(text, f.piece, clean, part === 'body' && pageOpen(e) ? 'players' : 'gm', part === 'body')
  return r.ok ? { next: { ...e, [part]: r.text }, newKey: `${part}:${lineHash(clean)}` } : r
}

const cleanWords = (words: string) => words.replace(/\s*[\r\n]+\s*/g, ' ').trim()

/** Whether anyone but the GM reads this line on the page as it is now (worked out again, never from the card alone). */
function readByPlayers(e: Entity, f: Found) {
  if (f.readers !== 'gm') return true
  if (f.part === 'gmNotes') return false
  if (!pageOpen(e)) return false
  if (f.part === 'summary') return true
  if (f.part.startsWith('field:')) return !e.fields[Number(f.part.slice(6))]?.gm
  return textLines(e.body ?? '', true).some((l) => l.line === f.line && l.readers !== 'gm')
}

/** A changed line would put a GM-only page's name in front of players: the names, and whether the words can wait beside it, GM only. */
export interface Secret {
  secret: string[]
  aside: boolean
}

/**
 * Use this (or Edit it’s words): one save, through saveEntity, with its own Undo. Words that go
 * straight into something players read are checked for GM-only names first (the names already in
 * the line are no news): with one there, nothing is written and the names come back, to be asked
 * about; `how` is the answer: 'show' writes them anyway, 'gm' puts them in a GM-only passage beside
 * the line instead (only in a page's text).
 */
export async function changeLine(worldId: string, pageId: string, f: Found, words: string, how?: 'show' | 'gm'): Promise<{ undo: () => Promise<void> } | { why: string } | Secret> {
  const world = await db.worlds.get(worldId)
  const row = await db.entities.get(f.rowId)
  const note = notesOf(world)[pageId]
  if (!row || !note) return { why: 'That page is gone.' }
  let mode = modeOf(f, !!note.told)
  if (mode === 'swap' && how !== 'show' && readByPlayers(row, f)) {
    const pages = await db.entities.where({ worldId }).toArray()
    const names = secretNamesInPlain(cleanWords(words), pages, f.line)
    if (names.length) {
      const aside = f.part === 'body' && f.line.split(f.piece).length === 2
      if (how !== 'gm') return { secret: names, aside }
      if (!aside) return { why: 'Those words can’t wait beside this line. Change the page yourself.' }
      mode = 'aside'
    }
  }
  const ours = f.aside !== undefined && (note.asides?.[f.rowId] ?? []).includes(lineHash(f.aside)) ? f.aside : undefined
  const r = changedPage(row, f, words, mode, ours)
  if ('why' in r) return r
  const saved = { ...r.next, updatedAt: Date.now() }
  await saveEntity(saved)
  // Only a passage players will be told of later is remembered; one kept GM only on purpose (told already) stays the GM's.
  const keepAside = r.aside && !note.told
  let left: HappenedNote | undefined
  await changeNote(worldId, pageId, (n) => {
    if (!n) return n
    let out = withDealt(n, f.rowId, [f.key.slice(f.rowId.length + 1), r.newKey])
    const had = (out.asides?.[f.rowId] ?? []).filter((h) => h !== r.replaced)
    if (keepAside || r.replaced) {
      const list = [...new Set([...had, ...(keepAside ? [r.aside!] : [])])]
      const asides = { ...(out.asides ?? {}) }
      if (list.length) asides[f.rowId] = list
      else delete asides[f.rowId]
      out = { ...out, asides: Object.keys(asides).length ? asides : undefined }
    }
    return (left = out)
  })
  return {
    undo: async () => {
      // Only while the line is still as this left it: a change made since stays.
      const now = await db.entities.get(f.rowId)
      if (now && JSON.stringify(now) === JSON.stringify(saved)) await saveEntity({ ...row, updatedAt: Date.now() })
      await noteBack(worldId, pageId, note, left)
    },
  }
}

/** Leave it: the line stays as it is and off the card. */
export async function leaveLine(worldId: string, pageId: string, f: Found) {
  const was = notesOf(await db.worlds.get(worldId))[pageId]
  let left: HappenedNote | undefined
  await changeNote(worldId, pageId, (n) => (left = n && withDealt(n, f.rowId, [f.key.slice(f.rowId.length + 1)])))
  return () => noteBack(worldId, pageId, was, left)
}

/** What still waits for players on the page, in plain words: “The new name has not been applied yet”. */
export function pendingWords(w: Pending | undefined, byId: Map<string, Pick<Entity, 'name'>>) {
  if (!w) return []
  const out: string[] = []
  if (w.name) out.push(`The new name, ${w.name}, has not been applied yet`)
  if (w.heldBy) out.push(`The new holder, ${w.heldBy === 'party' ? 'the party' : (byId.get(w.heldBy)?.name ?? 'someone else')}, has not been set yet`)
  if (w.parentId) out.push(`The move to ${byId.get(w.parentId)?.name ?? 'a new place'} has not been made yet`)
  if (w.status) out.push(`The status ${w.status === 'dead' ? 'Dead' : 'Captured'} has not been shown yet`)
  return out
}

/**
 * Leave the rest: on the page it happened to, the whole card (the note goes); on another page, that
 * page's card. `apply`: what still waited is made first, for the GM only (a page nobody but the GM
 * reads now, so there is nobody to tell), in the same write and the same Undo.
 */
export async function leaveRest(worldId: string, pageId: string, here: string, apply = false): Promise<(() => Promise<void>) | { why: string }> {
  const was = notesOf(await db.worlds.get(worldId))[pageId]
  let left: HappenedNote | undefined
  let why = ''
  const change = (n: HappenedNote | undefined) => (left = !n || here === pageId ? undefined : { ...n, closed: [...new Set([...(n.closed ?? []), here])] })
  if (!apply || here !== pageId || !was?.pending) {
    await changeNote(worldId, pageId, change)
    return () => noteBack(worldId, pageId, was, left)
  }
  const back = await inOneGo(worldId, async () => {
    const cur = await db.entities.get(pageId)
    const note = notesOf(await db.worlds.get(worldId))[pageId]
    if (!cur || !note?.pending) return
    if (pageOpen(cur)) return void (why = 'Players read this page, so the change waits until you tell them.')
    if (note.pending.parentId && (why = cantMove(cur, note.pending.parentId, await db.entities.where({ worldId }).toArray()))) return
    const next = applyPending(cur, note.pending, false)
    if (JSON.stringify(next) !== JSON.stringify(cur)) await saveEntity({ ...next, updatedAt: Date.now() })
    if (next.name !== cur.name) {
      await renameLinks(worldId, cur, next)
      await renamePins(worldId, cur, next)
    }
    await changeNote(worldId, pageId, change)
  })
  if (why) return { why }
  return async () => {
    await putBackRows(back)
    await noteBack(worldId, pageId, was, left)
  }
}

/** The events of a note that the page's readers haven't been shown yet. */
function unshownEvents(subject: Entity, note: HappenedNote, byId: Map<string, Entity>) {
  return [...(note.events ?? []), ...(note.event ? [note.event] : [])]
    .map((id) => byId.get(id))
    .filter((ev): ev is Entity => !!ev && ev.visibility === 'gm' && (subject.visibility === 'players' || !(subject.revealedTo ?? []).every((u) => ev.revealedTo?.includes(u))))
}

/** What Tell players now changes, worked out from the pages as they are: for the review and the write. */
export function tellPlan(subject: Entity, note: HappenedNote, pages: Entity[]) {
  const byId = new Map(pages.map((e) => [e.id, e]))
  const locked = subject.fields.filter((f) => f.gm && note.locked?.includes(f.key.trim().toLowerCase()))
  return {
    asides: waitingAsides(pages, note.asides),
    status: !!note.pending?.status || (!note.told && !!statusOf(note.kind) && subject.status === statusOf(note.kind) && !subject.statusKnown),
    waits: !!note.pending,
    pending: note.pending,
    events: unshownEvents(subject, note, byId),
    /** The details this note locked, now unlocked; one linking to a GM-only page still goes to nobody (the server drops it). */
    details: locked,
  }
}

/**
 * Tell players now: the page's status shown, what waited made, the details this note locked
 * unlocked, the events shown to whoever reads the page (every player, or those it was shown to by
 * name), and each waiting wording swapped in for the line beside it. One Undo for all of it.
 */
export async function tellNow(worldId: string, pageId: string): Promise<{ undo: () => Promise<void>; note: string } | { why: string }> {
  const world = await db.worlds.get(worldId)
  const note = notesOf(world)[pageId]
  const subject = await db.entities.get(pageId)
  if (!world || !note || !subject) return { why: 'That page is gone.' }
  if (!pageOpen(subject)) return { why: 'Players can’t read this page, so there is nothing to tell them here.' }
  let why = ''
  let renameNote = ''
  let left: HappenedNote | undefined
  const back = await inOneGo(worldId, async () => {
    const cur = (await db.entities.get(pageId))!
    const pages = await db.entities.where({ worldId }).toArray()
    const n = notesOf(await db.worlds.get(worldId))[pageId] ?? note
    if (n.pending?.parentId && (why = cantMove(cur, n.pending.parentId, pages))) return
    let next: Entity = structuredClone(cur)
    const status = n.pending?.status ?? statusOf(n.kind)
    if (status && (n.pending?.status || next.status === status)) next = { ...next, status, statusKnown: true }
    if (n.pending) next = applyPending(next, { ...n.pending, status: undefined }, true)
    next.fields = next.fields.map((f) => (f.gm && n.locked?.includes(f.key.trim().toLowerCase()) ? (({ gm: _g, ...rest }) => rest)(f) : f))
    const renamed = next.name !== cur.name ? { before: cur, after: next } : undefined
    if (JSON.stringify(next) !== JSON.stringify(cur)) await saveEntity({ ...next, updatedAt: Date.now() })
    for (const ev of unshownEvents(cur, n, new Map(pages.map((e) => [e.id, e]))))
      await saveEntity(cur.visibility === 'players' ? { ...ev, visibility: 'players', updatedAt: Date.now() } : { ...ev, revealedTo: [...new Set([...(ev.revealedTo ?? []), ...(cur.revealedTo ?? [])])], updatedAt: Date.now() })
    for (const a of waitingAsides(pages, n.asides)) {
      const row = (await db.entities.get(a.page.id))!
      const body = swapAsideIn(row.body, a.line, a.newLine)
      if (body !== undefined) await saveEntity({ ...row, body, updatedAt: Date.now() })
    }
    if (renamed) {
      renameNote = await renameLinks(worldId, renamed.before, renamed.after)
      await renamePins(worldId, renamed.before, renamed.after)
    }
    await changeNote(worldId, pageId, (x) => (left = x && { ...x, told: true, waits: undefined, pending: undefined, name: undefined, asides: undefined, events: undefined, locked: undefined, ...(renamed ? { from: renamed.before.name } : {}) }))
  })
  if (why) return { why }
  return {
    note: renameNote,
    undo: async () => {
      await putBackRows(back)
      await noteBack(worldId, pageId, note, left)
    },
  }
}
