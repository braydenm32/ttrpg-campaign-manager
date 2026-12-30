import { blankLectern, blankPrep, db, newId, type Brought, type CalDate, type Campaign, type CheckItem, type Encounter, type Entity, type PrepScene, type Session, type SessionPrep, type World } from './db'
import { encounterLoaded } from './encounters'
import { onePress } from './onePress'

/** Today's date on this device, "2026-10-26" (not UTC, which is a day off in the evening or morning in many places). */
export function localDate(t: number | Date = new Date()) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A leftover from session #n, tagged so the GM can see where it came from. */
const carried = <T extends CheckItem>(items: T[] | undefined, n: number) =>
  (items ?? []).filter((x) => !x.done && x.text.trim()).map((x) => ({ id: newId(), done: false, text: /\(from #\d+\)$/.test(x.text) ? x.text : `${x.text} (from #${n})` }))

/**
 * An unplayed scene from session #n, with its scene card. Its fight comes with it when that fight
 * waits for the next session too (`fights` maps the old fight to its copy there); otherwise the card
 * drops it, as the fight belongs to that session's plan.
 */
const carriedScenes = (scenes: PrepScene[] | undefined, n: number, fights: Map<string, string> = new Map()): PrepScene[] => {
  const left = (scenes ?? []).filter((x) => !x.done && x.text.trim())
  return carried(left, n).map((c, i) => {
    const card = { ...left[i] }
    const fight = card.encounterId && fights.get(card.encounterId)
    if (fight) card.encounterId = fight
    else delete card.encounterId
    return { ...card, ...c }
  })
}

/**
 * Fights planned before fights were marked when they're fought (sessions started before this date):
 * nothing tells which of them were fought, so they don't carry over.
 */
const FIGHTS_MARKED_FROM = Date.UTC(2026, 10, 30)

/**
 * Whether a planned fight was fought: marked when it was loaded into the Lectern, or its scene was
 * played, or its fighters are still in the initiative list.
 */
export const wasFought = (s: Pick<Session, 'prep' | 'lectern'>, enc: Encounter) =>
  !!enc.fought || !!s.prep?.scenes.some((x) => x.done && x.encounterId === enc.id) || encounterLoaded(s.lectern, enc)

/** A copy of a fight for another session: new ids, not fought yet, and tagged with where it came from (if `n`). */
export const copyFight = (enc: Encounter, n?: number): Encounter => ({
  ...structuredClone(enc),
  id: newId(),
  name: n === undefined || /\(from #\d+\)$/.test(enc.name) ? enc.name : `${enc.name} (from #${n})`,
  foes: enc.foes.map((f) => ({ ...f, id: newId() })),
  fought: undefined,
})

/** The fights session #n planned and never fought, as copies for the next session (and which became which). */
function waitingFights(s: Session | undefined) {
  const map = new Map<string, string>()
  if (!s?.prep || (s.startedAt ?? s.createdAt ?? 0) < FIGHTS_MARKED_FROM) return { fights: [] as Encounter[], map }
  const fights = s.prep.encounters.filter((e) => e.foes.length && !wasFought(s, e)).map((e) => {
    const copy = copyFight(e, s.number)
    map.set(e.id, copy.id)
    return copy
  })
  return { fights, map }
}

/**
 * The session a campaign plays next, for booking a date and for carrying leftovers on: the first one
 * (lowest number) that hasn't been played, started or recorded. Not the last one written: a GM who
 * plans ahead has several waiting.
 */
export const firstUnplayed = (sessions: Session[], today = localDate()) =>
  [...sessions].sort((a, b) => a.number - b.number).find((s) => !isPlayed(s, today) && !s.startedAt && !s.recordings.length)

/**
 * The session in hand out of a campaign's sessions: one that was started and isn't played yet, else
 * the first one with a date that hasn't been played (booked ahead, or overdue), else the first one
 * not played yet. The Desk, the Session area and "Mark as played" all go by this.
 */
export function inHand(sessions: Session[], today = localDate()) {
  const own = [...sessions].sort((a, b) => a.number - b.number)
  return own.find((s) => !!s.startedAt && !isPlayed(s, today)) ?? own.find((s) => !!s.date && !isPlayed(s, today)) ?? own.find((s) => !isPlayed(s, today))
}

/**
 * The sessions of the same campaign that come before this one, the nearest first: the ones with a
 * lower number (sessions are numbered in the order they're played). The first of them is "last
 * time" for the session being prepared; the prep helper and the Lectern's "Previously on…" go by
 * the same list.
 */
export const sessionsBefore = <S extends Pick<Session, 'campaignId' | 'number'>>(sessions: S[], session: Pick<Session, 'campaignId' | 'number'>) =>
  sessions.filter((s) => s.campaignId === session.campaignId && s.number < session.number).sort((a, b) => b.number - a.number)

/**
 * Books a date for the next session: the next one to play, if it's already made, takes the date;
 * otherwise a new one is made.
 */
export async function bookNextSession(worldId: string, campaignId: string, date: string) {
  const next = firstUnplayed(await db.sessions.where({ campaignId }).toArray())
  if (next) {
    await db.sessions.update(next.id, { date })
    return { ...next, date }
  }
  // (Not through createNextSession: this runs inside its caller's transaction (src/players/bookDate.ts), which
  // may not wait for another press's job. A session made a moment ago is found above.)
  return makeNextSession(worldId, campaignId, date)
}

/** A session's brought things as kept, cleaned (an entry can come from a backup or another device). */
function readBrought(v: unknown): Brought | undefined {
  if (!v || typeof v !== 'object') return undefined
  const b = v as Record<string, unknown>
  const ids = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : [])
  const out: Brought = { from: typeof b.from === 'number' ? b.from : 0, title: typeof b.title === 'string' ? b.title : '', scenes: ids(b.scenes), clues: ids(b.clues), fights: ids(b.fights) }
  return out.scenes.length || out.clues.length || out.fights.length ? out : undefined
}

/** What a session brought from the last one, until its card on Prepare is answered (gmScreen.brought). */
export const broughtOf = (world: Pick<World, 'gmScreen'> | null | undefined, sessionId: string) => readBrought(world?.gmScreen?.brought?.[sessionId])

/**
 * The GM screen with what a session brought changed (undefined: taken away), and the entries of the
 * sessions in `gone` (ones just binned) dropped. Never dropped for a session this device merely
 * doesn't have: on another device the world can arrive a moment before the session it speaks of.
 */
export function withBrought(world: Pick<World, 'gmScreen'>, sessionId: string, b: Brought | undefined, gone: readonly string[] = []) {
  const gm = { pages: [], rolls: [], ...(world.gmScreen ?? {}) }
  const all: Record<string, Brought> = {}
  for (const [k, v] of Object.entries(gm.brought ?? {})) {
    const kept = readBrought(v)
    if (kept && k !== sessionId && !gone.includes(k)) all[k] = kept
  }
  const next = readBrought(b)
  if (next && sessionId && !gone.includes(sessionId)) all[sessionId] = next
  return { ...gm, brought: Object.keys(all).length ? all : undefined }
}

/** Changes what a session brought (read fresh, in one go with the world); `gone`: sessions just binned, whose notes go. */
export async function changeBrought(worldId: string, sessionId: string, change: (now: Brought | undefined) => Brought | undefined, gone: readonly string[] = []) {
  await db.transaction('rw', db.worlds, async () => {
    const world = await db.worlds.get(worldId)
    if (!world) return
    const next = change(broughtOf(world, sessionId))
    const gmScreen = withBrought(world, sessionId, next, gone)
    if (JSON.stringify(gmScreen.brought) === JSON.stringify(world.gmScreen?.brought)) return
    await db.worlds.update(worldId, { gmScreen, updatedAt: Date.now() })
  })
}

/** What came into a plan from session `from`, added to what the session already says it brought. */
const addBrought = (now: Brought | undefined, from: Pick<Session, 'number' | 'title'>, prep: Pick<SessionPrep, 'scenes' | 'clues' | 'encounters'>): Brought => ({
  from: from.number,
  title: from.title,
  scenes: [...(now?.scenes ?? []), ...prep.scenes.map((x) => x.id)],
  clues: [...(now?.clues ?? []), ...prep.clues.map((x) => x.id)],
  fights: [...(now?.fights ?? []), ...prep.encounters.map((x) => x.id)],
})

/**
 * Makes the next session of a campaign. The prep starts with the clues the players haven't found
 * and the scenes they didn't reach last time, and the Lectern starts where the party left off
 * (same place, same people around), but only when that last session was played, or at least
 * started at the table (a GM who skipped "Mark as played" still gets the leftovers): one never
 * played hands nothing on. What came is noted (gmScreen.brought) for the card on the new session's Prepare.
 * It has no date until one is set or booked.
 */
export const createNextSession = (worldId: string, campaignId: string, date = '') =>
  // A double click on any of its buttons made two sessions with one number (CODE-1): the second press gets the first one's session.
  onePress(`session:${campaignId}`, () => makeNextSession(worldId, campaignId, date))

async function makeNextSession(worldId: string, campaignId: string, date: string) {
  const all = await db.sessions.where({ campaignId }).sortBy('number')
  const prev = all.at(-1)
  const number = (prev?.number ?? 0) + 1
  const prep = blankPrep()
  // Only a session that was played, or started, hands anything on (its plan, its place, its people).
  const bring = !!prev && (isPlayed(prev) || !!prev.startedAt)
  if (prev?.prep && bring) {
    const { fights, map } = waitingFights(prev)
    prep.clues = carried(prev.prep.clues, prev.number)
    prep.encounters = fights
    prep.scenes = carriedScenes(prev.prep.scenes, prev.number, map)
  }
  const lectern = blankLectern()
  if (prev?.lectern && bring) {
    lectern.sceneId = prev.lectern.sceneId
    lectern.sceneText = prev.lectern.sceneText
    lectern.presentIds = [...prev.lectern.presentIds]
  }
  const session: Session = {
    id: newId(),
    worldId,
    campaignId,
    number,
    title: `Session ${number}`,
    date,
    notes: '',
    // Set from the start, so the session never counts as one from before the two boxes (notesFromPlay).
    happened: '',
    recap: '',
    visibility: 'gm',
    entityIds: [],
    recordings: [],
    prep: prep.clues.length || prep.scenes.length || prep.encounters.length ? prep : undefined,
    lectern: prev?.lectern && bring ? lectern : undefined,
    createdAt: Date.now(),
  }
  await db.sessions.add(session)
  if (prev && session.prep) await changeBrought(worldId, session.id, () => addBrought(undefined, prev, session.prep!))
  return session
}

/** The player characters who play in a campaign: ones marked for it, or for no campaign in particular. */
export function partyOf(entities: Entity[], campaignId: string | undefined, { activeOnly = false } = {}) {
  return entities.filter(
    (e) =>
      e.type === 'pc' &&
      !e.template &&
      (!campaignId || !e.campaignId || e.campaignId === campaignId) &&
      (!activeOnly || !e.status || e.status === 'alive'),
  )
}

/**
 * Where a session is in its life: Planned (nothing written yet), Preparing (a plan, prep or notes
 * on it), Playing (started at the table, or live or recording right now) and Played. Played comes
 * from "Mark as played" at the end of Wrap up, or, for sessions from before there was such a mark,
 * from a written recap or a date that has gone by.
 */
export type SessionStage = 'planned' | 'preparing' | 'playing' | 'played'

export const STAGES: Record<SessionStage, { label: string; tone: string }> = {
  planned: { label: 'Planned', tone: '' },
  preparing: { label: 'Preparing', tone: 'warn' },
  playing: { label: 'Playing', tone: 'good' },
  played: { label: 'Played', tone: 'done' },
}

type StageFacts = Pick<Session, 'recap' | 'date' | 'notes' | 'prep' | 'startedAt' | 'playedAt'> & { happened?: string; createdAt?: number }

/**
 * Sessions made from this day on are only played once "Mark as played" says so (or a recap is
 * written on one never started). Older ones, from before there was such a mark, also count as
 * played once their date has gone by, as they always did.
 */
const MARK_NEEDED_SINCE = new Date(2026, 10, 27).getTime()

/** Whether a date that has gone by is enough to call a session played: only for sessions from before "Mark as played". */
const datePlays = (s: { date: string; createdAt?: number }, today: string) => !!s.date && s.date < today && (s.createdAt ?? 0) < MARK_NEEDED_SINCE

/**
 * Whether a session has been played: marked played. A session you pressed "Start playing" on is not,
 * however much recap you type, until you mark it. Only a session never started in the app (an old
 * or imported one) counts as played by a written recap, or, for one made before "Mark as played"
 * existed, by a date that has gone by.
 */
export const isPlayed = (s: Pick<Session, 'recap' | 'date' | 'playedAt'> & { startedAt?: number; createdAt?: number }, today = localDate()) =>
  !!s.playedAt || (!s.startedAt && (!!s.recap.trim() || datePlays(s, today)))

/** Whether a session's date has gone by without it being started or marked played: the Desk asks what happened. */
export const isOverdue = (s: Pick<Session, 'recap' | 'date' | 'playedAt'> & { startedAt?: number; createdAt?: number }, today = localDate()) =>
  !!s.date && s.date < today && !s.startedAt && !isPlayed(s, today)

/** Whether there's any plan for a session yet. */
const hasPlan = (s: StageFacts) => {
  const p = s.prep
  return !!(s.notes.trim() || s.happened?.trim() || p?.strongStart.trim() || p?.scenes.length || p?.clues.length || p?.encounters.length)
}

/** A session's stage. `live` says it's being played right now (live to players, or recording on this device). */
export function sessionStage(s: StageFacts, live = false, today = localDate()): SessionStage {
  if (s.playedAt) return 'played'
  if (live) return 'playing'
  if (s.startedAt) return 'playing'
  if (s.recap.trim() || datePlays(s, today)) return 'played'
  return hasPlan(s) ? 'preparing' : 'planned'
}

/** The part of a session that opens when the address names none: Wrap up once it's being played or has been, otherwise Prepare. */
export const sessionFirstTab = (s: StageFacts) => (['playing', 'played'].includes(sessionStage(s)) ? 'notes' : 'prep')

/** Whether a session has been played (the old name, kept for the places that ask it this way). */
export const playedAlready = isPlayed

/**
 * "Start playing": the session is under way (the first time only, so the start time stays the real
 * one). It also notes the world's date as the day the session starts in the world, if the session
 * has none yet. Gives back an undo that puts it back to not started, or nothing if it was already
 * under way. The buttons go through the "Start playing" box (src/startPlaying.tsx, startWith), which
 * also goes live and says what happened in the note at the bottom.
 */
export async function startPlaying(sessionId: string) {
  const before = await db.sessions.get(sessionId)
  if (!before || before.startedAt) return undefined
  const today = before.worldDate ? undefined : (await db.worlds.get(before.worldId))?.calendar?.today
  await db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => stampStart(s, today))
  const backToPlanning = await campaignUnderWay(before.campaignId)
  return async () => {
    await notStarted(sessionId, !!today)
    await backToPlanning?.()
  }
}

/**
 * A campaign still in Planning becomes Active the first time one of its sessions is started (Start
 * playing, or starting a scene) or marked played, and starting a session in a Paused campaign
 * carries it on (Active again). `from` is the statuses that change: marking a session played only
 * moves Planning on, so wrapping up a paused campaign's last session leaves it paused. Gives back an
 * undo that puts the status back as it was, or nothing if it didn't change.
 */
export async function campaignUnderWay(campaignId: string, from: Campaign['status'][] = ['planning', 'paused']) {
  const was = (await db.campaigns.get(campaignId))?.status
  if (!was || !from.includes(was)) return undefined
  await db.campaigns.update(campaignId, { status: 'active' })
  return async () => {
    if ((await db.campaigns.get(campaignId))?.status === 'active') await db.campaigns.update(campaignId, { status: was })
  }
}

/**
 * "Not started after all": takes a start back, so the session is being prepared again. The date in
 * the world that the start gave it goes too (so a later, real start takes the world's date then).
 */
export const notStarted = (sessionId: string, clearWorldDate?: boolean) =>
  db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      if (clearWorldDate ?? s.playStart?.datedWorld) delete s.worldDate
      delete s.startedAt
      delete s.playStart
    })

/**
 * The first time a session is started: notes the time, what was already planned (see
 * Session.playStart) and, if the session has no date in the world yet, the world's date today.
 */
export function stampStart(s: Session, worldToday?: CalDate) {
  if (s.startedAt) return
  s.startedAt = Date.now()
  s.playStart = { entityIds: [...s.entityIds] }
  if (worldToday && !s.worldDate) {
    s.worldDate = { ...worldToday }
    s.playStart.datedWorld = true
  }
}

/** Pages that came up in play: added after play began, or put in a scene, a fight or the Lectern's place. Without a start mark, all of those linked. */
export function featuredInPlay(s: Pick<Session, 'entityIds' | 'lectern' | 'startedAt' | 'playedAt' | 'playStart'>) {
  if (!s.startedAt) return s.playedAt ? s.entityIds : []
  const l = s.lectern
  const played = new Set([l?.sceneId, ...(l?.presentIds ?? []), ...(l?.combat?.combatants.map((c) => c.entityId) ?? [])].filter((x): x is string => !!x))
  if (!s.playStart) return played.size ? s.entityIds.filter((id) => played.has(id)) : s.entityIds
  const planned = new Set(s.playStart.entityIds)
  return s.entityIds.filter((id) => !planned.has(id) || played.has(id))
}

/**
 * The pages players read under a session: the ones that came up in play (featuredInPlay), never the rest
 * of the plan (SESSION-31). One nobody pressed Start playing on has no mark of what was only planned: once
 * it has been played its pages all count, and until then none do. The server sends players the same
 * (public.pages_in_play, 20261230130001_pages_in_play.sql): change the two together.
 */
export function pagesPlayersRead(s: Session, today = localDate()) {
  if (s.startedAt) return featuredInPlay(s)
  return isPlayed(s, today) ? s.entityIds : []
}

/** A session as players read it, for the GM looking as a player. A player's own copy (`shared`) came from the server that way already. */
export const asPlayersRead = (s: Session, shared: boolean): Session => (shared ? s : { ...s, entityIds: pagesPlayersRead(s) })

/**
 * A session played before there were two notes boxes, and never started: its one box was the record
 * of what happened, so that is what its notes count as (they still show under Plan). Sessions made
 * since always have a "What happened" (empty to begin with), so they never count as this.
 */
const playedInOneBox = (s: Pick<Session, 'happened' | 'playedAt' | 'playStart'>) => !!s.playedAt && !s.playStart && s.happened === undefined

/**
 * What the GM wrote about what happened: the "What happened" box. A session started before there
 * were two boxes kept everything in one, with a copy of it as it was at the start (playStart.notes):
 * what was typed after that counts too (all of it, if the start of it was changed since). A session
 * played in one box before that (see playedInOneBox) counts all its notes.
 */
export function notesFromPlay(s: Pick<Session, 'notes' | 'happened' | 'startedAt' | 'playedAt' | 'playStart'>) {
  if (playedInOneBox(s)) return s.notes
  const before = s.playStart?.notes
  const old = s.startedAt && typeof before === 'string' ? (s.notes.startsWith(before) ? s.notes.slice(before.length) : s.notes) : ''
  return [old.trim(), s.happened?.trim() ?? ''].filter(Boolean).join('\n\n')
}

/**
 * The plan written before the game: the "Plan" box. On a session started before there were two
 * boxes, only what was there at the start (the rest counts as what happened, see notesFromPlay);
 * on one played in one box before that, none (it was all what happened).
 */
export function planNotes(s: Pick<Session, 'notes' | 'happened' | 'startedAt' | 'playedAt' | 'playStart'>) {
  if (playedInOneBox(s)) return ''
  const before = s.playStart?.notes
  if (!s.startedAt || typeof before !== 'string') return s.notes
  return s.notes.startsWith(before) ? before : ''
}

/** A line for “What happened” as the quick note writes it: “- 21:04 …”, the time first. */
export const timedLine = (line: string) => `- ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ${line}`

/** Adds a line to the end of a session's "What happened" (a quick note, a roll), for Dexie's modify. */
export function addHappened(s: Session, line: string) {
  const was = s.happened ?? ''
  s.happened = `${was.trimEnd()}${was.trim() ? '\n' : ''}${line}`
}

/**
 * "Not played yet": takes the mark back. The session goes back to Playing (it was started), so
 * "Mark as played" is there again; a recap or a past date no longer makes it played. Gives back an
 * undo that restores the mark.
 */
export async function unmarkPlayed(session: Session) {
  const { playedAt, startedAt } = session
  await db.sessions.update(session.id, { playedAt: undefined, startedAt: startedAt ?? Date.now() })
  return () => db.sessions.update(session.id, { playedAt, startedAt })
}

/**
 * The fights a session never fought, for the session after it: copies of the ones it doesn't have
 * yet, and which fight each one is there (a copy of the same name already there counts as it).
 */
function waitingFightsFor(session: Session, next: Session) {
  const { fights, map } = waitingFights(session)
  const have = new Map((next.prep?.encounters ?? []).map((e) => [e.name, e.id]))
  const fresh: Encounter[] = []
  let there = 0
  for (const [old, copyId] of map) {
    const copy = fights.find((f) => f.id === copyId)!
    const same = have.get(copy.name)
    if (same) {
      map.set(old, same)
      there++
    } else fresh.push(copy)
  }
  return { fights: fresh, map, there }
}

/**
 * "Mark as played", at the end of Wrap up: the session is done and the next one becomes the one in
 * hand (see inHand). Unfound clues, unplayed scenes and fights never fought (with their scene cards'
 * links to them) carry over to it, and so does a fight still going when the night ended: into a new session if the
 * campaign has none waiting, or added to the end of the next one's plan if it's already made. A date
 * still ahead (or none) becomes today, the day it was played. Gives back the next session, how much
 * was carried into one that already existed, and an undo that takes all of it back (and the session
 * it made, if nobody has touched it since).
 */
/**
 * What marking a session played carries into the next one (`next`; none waiting: the one that will be
 * made from it, which starts with all of them): unfound clues, unplayed scenes and fights never fought
 * that it doesn't have already (by their words; a fight of that name there already is the same one,
 * counted in `there`), and a fight still going if it has none of its own. Pure: markPlayed carries
 * exactly these, and Tonight's two-minute box counts them.
 */
export function leftoversFor(session: Session, next: Session | undefined) {
  const fresh = <T extends CheckItem>(items: T[], have: CheckItem[] | undefined) => {
    const texts = new Set((have ?? []).map((x) => x.text))
    return items.filter((x) => !texts.has(x.text))
  }
  const toFight = next ? waitingFightsFor(session, next) : { ...waitingFights(session), there: 0 }
  const clues = fresh(carried(session.prep?.clues, session.number), next?.prep?.clues)
  const scenes = fresh(carriedScenes(session.prep?.scenes, session.number, toFight.map), next?.prep?.scenes)
  const running = session.lectern?.combat.combatants.some((c) => !c.defeated) && (session.lectern?.combat.round ?? 0) > 0 && !next?.lectern?.combat.combatants.length ? session.lectern!.combat : undefined
  return { clues, scenes, toFight, running }
}

export async function markPlayed(session: Session) {
  const today = localDate()
  const date = !session.date || session.date > today ? today : session.date
  await db.sessions.update(session.id, { playedAt: Date.now(), startedAt: session.startedAt ?? Date.now(), date })
  // A campaign in Planning has now been played: it's Active (Undo puts it back).
  const backToPlanning = await campaignUnderWay(session.campaignId, ['planning'])
  const others = (await db.sessions.where({ campaignId: session.campaignId }).toArray()).filter((s) => s.id !== session.id)
  const waiting = inHand(others, today)
  const made = waiting ? undefined : await createNextSession(session.worldId, session.campaignId)
  const next = waiting ?? made!
  // Leftovers go into the next session's plan, unless they're there already (from an earlier go, or because it was just made from this one).
  // Fights never fought wait too (a fight of that name there already, from making it just now, is the same one),
  // and a fight still going when the night ended carries on where it stopped, if the next session has none of its own.
  const { clues, scenes, toFight, running } = leftoversFor(session, next)
  const added = new Set<string>([...clues, ...scenes, ...toFight.fights].map((x) => x.id))
  if (added.size || running)
    await db.sessions
      .where('id')
      .equals(next.id)
      .modify((s) => {
        s.prep ??= blankPrep()
        s.prep.clues = [...s.prep.clues, ...clues]
        s.prep.scenes = [...s.prep.scenes, ...scenes]
        s.prep.encounters = [...s.prep.encounters, ...toFight.fights]
        if (running) {
          s.lectern = { ...blankLectern(), ...s.lectern }
          s.lectern.combat = structuredClone(running)
        }
      })
  // The card on its Prepare says what came, whether the session was just made or already waiting.
  if (added.size) await changeBrought(session.worldId, next.id, (now) => addBrought(now, session, { scenes, clues, encounters: toFight.fights }))
  // The new session as this left it, to tell on Undo whether anybody has touched it since.
  const asMade = made && (added.size || running ? await db.sessions.get(made.id) : made)
  const undo = async () => {
    // All three go back as they were: a session that was never started isn't left "being played".
    await db.sessions.update(session.id, { playedAt: undefined, date: session.date, startedAt: session.startedAt })
    await backToPlanning?.()
    if (made) {
      const now = await db.sessions.get(made.id)
      if (now && JSON.stringify(now) === JSON.stringify(asMade)) {
        await db.sessions.delete(made.id)
        return void (await changeBrought(session.worldId, made.id, () => undefined))
      }
    }
    if (added.size) await changeBrought(session.worldId, next.id, (now) => now && { ...now, scenes: now.scenes.filter((id) => !added.has(id)), clues: now.clues.filter((id) => !added.has(id)), fights: now.fights.filter((id) => !added.has(id)) })
    if (added.size || running)
      await db.sessions
        .where('id')
        .equals(next.id)
        .modify((s) => {
          if (running && s.lectern && JSON.stringify(s.lectern.combat) === JSON.stringify(running)) s.lectern.combat = { round: 0, combatants: [] }
          if (!s.prep) return
          s.prep.clues = s.prep.clues.filter((x) => !added.has(x.id))
          s.prep.scenes = s.prep.scenes.filter((x) => !added.has(x.id))
          s.prep.encounters = s.prep.encounters.filter((x) => !added.has(x.id))
        })
  }
  return { next, undo, carried: { clues: clues.length, scenes: scenes.length, fights: toFight.fights.length + toFight.there, fightGoing: !!running } }
}
