import { blankLectern, db, newId, type LecternState } from './db'
import { roll, type Roll } from './dice'
import { anyNumbered, countsOf, tickConditions, untick, type ConditionCounts, type Tick } from './conditions'
import { initiativeOrder } from './encounters'
import { fightRule, foesWinTies, numbered } from './initiativeRules'
import { addHappened, timedLine } from './sessions'
import { shareRoll } from './cloud/table'
import { pcHps, writeHpToPages } from './oneHp'
import { toast } from './undo'

/**
 * What running a session needs from anywhere, not only from the Lectern: passing the turn, rolling
 * the GM's dice, and a quick line for “What happened”. The Lectern and the playing bar (with its
 * table kit, src/playingBar.tsx) both use these, so a turn passed or a note added in one shows in the other.
 */

/** `counts`: the conditions the GM turned round in this world (src/conditions.ts), read only when somebody in the fight has one with a number. */
export type Edit = (fn: (l: LecternState, counts?: ConditionCounts) => void) => unknown

/**
 * Changes a session's Lectern atomically, starting from what's saved, so quick clicks never
 * overwrite each other. Anyone who turns up in a scene is also listed as featured in the session.
 * A player character's hit points changed here are written on their page in the same write
 * (src/oneHp.tsx), so there is never a moment when the page's old number could win over a hit.
 */
export const editLectern =
  (sessionId: string): Edit =>
  async (fn) => {
    // The pages are only held for a fight with player characters in it: the rest never waits for them.
    const was = await db.sessions.get(sessionId)
    const now = was?.lectern
    const counts = was && anyNumbered(now?.combat) ? countsOf(await db.worlds.get(was.worldId)) : undefined
    const change = async () => {
      let hurt: ReturnType<typeof pcHps> | undefined
      await db.sessions
        .where('id')
        .equals(sessionId)
        .modify((s) => {
          s.lectern = { ...blankLectern(), ...s.lectern }
          const before = pcHps(s.lectern)
          fn(s.lectern, counts)
          settleOpening(s.lectern.combat)
          const fresh = s.lectern.presentIds.filter((id) => !s.entityIds.includes(id))
          if (fresh.length) s.entityIds = [...s.entityIds, ...fresh]
          hurt = s.lectern.scratchHp ? undefined : new Map([...pcHps(s.lectern)].filter(([id, x]) => before.has(id) && before.get(id)!.hp !== x.hp))
        })
      return hurt
    }
    if (!now || now.scratchHp || !pcHps({ ...blankLectern(), ...now }).size) return void (await change())
    await db.transaction('rw', db.sessions, db.entities, async () => {
      const hurt = await change()
      if (hurt?.size) await writeHpToPages([...hurt.values()])
    })
  }

/**
 * Who in a running fight has no number yet, by name, in the order the list shows them (8.1): a fight
 * may start before everyone has rolled, and the screens that run it say who is missing. Nobody in a way
 * of playing without numbers (spotlight, free order), or before the fight starts.
 */
export function noNumberYet(combat: LecternState['combat'], system?: string): string[] {
  if (!combat.activeId || !numbered(fightRule(combat, system))) return []
  return combat.combatants.filter((c) => !c.defeated && c.init === null).map((c) => c.name)
}

/**
 * A fight started before everyone had a number (`combat.opening`): until the first Next, each number that
 * comes in puts the marker back at the top of the order, so the turn begins with whoever rolled highest and
 * not with whoever happened to be first in the list. Once the turn has moved in any other way it is left alone.
 */
function settleOpening(combat: LecternState['combat']) {
  if (!combat.opening) return
  const top = combat.activeId === combat.opening ? initiativeOrder(combat.combatants, foesWinTies(combat)).find((c) => !c.defeated) : undefined
  if (top) combat.activeId = combat.opening = top.id
  else delete combat.opening
}

/**
 * Passes the turn on (1) or back (-1), counting rounds, skipping anyone who is down; on a fight that
 * hasn't started, starts it. Passing the turn on also counts down the conditions of whoever just
 * finished (“Burning 2” becomes “Burning 1”), and says which ones ran out.
 */
/** The numbers the last "Next turn" counted down, on whom and in which round, so "Back" can give them back (PLAY-5). */
let lastTick: { fighterId: string; ticks: Tick[]; round: number } | undefined

export async function stepTurn(edit: Edit, dir: 1 | -1, /** The campaign's game: the fight keeps its way of doing initiative (src/initiativeRules.ts) once the turn moves. */ system?: string) {
  const ended: string[] = []
  await edit((l, counts) => {
    // Nothing is kept while the game is still loading (''), so a fight is never fixed to the wrong way.
    if (system) l.combat.rule ??= fightRule(l.combat, system).id
    const order = initiativeOrder(l.combat.combatants, foesWinTies(l.combat, system)).filter((c) => !c.defeated)
    if (!order.length) return
    const i = order.findIndex((c) => c.id === l.combat.activeId)
    if (i < 0) {
      l.combat.activeId = order[0].id
      l.combat.round = Math.max(1, l.combat.round)
      // Started before everyone had a number (8.1): the marker waits at the top for the numbers still to come.
      if (noNumberYet(l.combat, system).length) l.combat.opening = l.combat.activeId
      // Starting the fight closes "Ask for initiative" (phones stop offering the roll), unless someone asked has yet to answer.
      const call = l.rollCall?.initiative ? l.rollCall : undefined
      const missing = call && l.combat.combatants.some((c) => !c.defeated && c.init === null && c.entityId && call.to.includes(c.entityId))
      if (call && !missing) l.rollCall = undefined
      return
    }
    // The first Next: the order stands from here, and nobody is asked for a number any more.
    if (dir === 1 && l.combat.opening) {
      delete l.combat.opening
      if (l.rollCall?.initiative) l.rollCall = undefined
    }
    const ticks: Tick[] = []
    const roundWas = l.combat.round
    if (dir === 1) for (const k of tickConditions(order[i], { system, counts }, ticks)) ended.push(`${k} on ${order[i].name}`)
    let j = i + dir
    if (j >= order.length) {
      j = 0
      l.combat.round++
    } else if (j < 0) {
      if (l.combat.round <= 1) return
      j = order.length - 1
      l.combat.round--
    }
    // Back after Next: whoever gets that turn back gets back the numbers Next counted down, and only those. The turn and
    // the round are worked out from the order as it is now; everything else on the fight (hit points, a condition put on
    // or a fighter added since) is as it was left. Somebody new in between is stopped at first: the numbers wait for that.
    l.combat.activeId = order[j].id
    if (dir === 1) lastTick = ticks.length ? { fighterId: order[i].id, ticks, round: roundWas } : undefined
    else if (lastTick?.fighterId === order[j].id && lastTick.round === l.combat.round) {
      untick(order[j], lastTick.ticks)
      lastTick = undefined
    }
  })
  if (ended.length) toast(`${ended.join(', ')} ${ended.length === 1 ? 'has' : 'have'} run out.`)
}

/** Whose turn it is, and who comes after them (skipping anyone down), in a running fight. */
export function turnNow(l: LecternState, system?: string) {
  const order = initiativeOrder(l.combat.combatants, foesWinTies(l.combat, system)).filter((c) => !c.defeated)
  const i = order.findIndex((c) => c.id === l.combat.activeId)
  if (i < 0) return undefined
  return { round: l.combat.round, order, at: i, now: order[i], next: order.length > 1 ? order[(i + 1) % order.length] : undefined }
}

/** The dice as players get them: a saved roll goes out as its dice alone ("Assassin in the choir: d20+7" is the GM's own name for it). */
const diceOnly = (r: Roll) => (r.expr.includes(': ') && !r.typed ? r.expr.slice(r.expr.lastIndexOf(': ') + 2) : r.expr)

/** Sends one of the GM's rolls to the players following live (its dice, never the GM's name for it). */
export const sendRoll = (worldId: string, r: Roll) =>
  shareRoll(worldId, { who: 'GM', expr: r.typed ? 'Real dice' : diceOnly(r), total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, typed: r.typed })

/**
 * Rolls dice on the Lectern (and for players to see, if the GM chose that). Throws on dice it can't
 * read. A saved roll's name ("Assassin in the choir") stays in the GM's own list: players only get the dice.
 */
export function rollOnLectern(edit: Edit, what: string | Roll, shareTo?: string) {
  const r = typeof what === 'string' ? roll(what) : what
  edit((l) => void (l.rolls = [{ ...r, id: newId(), at: Date.now() }, ...l.rolls].slice(0, 30)))
  if (shareTo) void sendRoll(shareTo, r)
  return r
}

/** Where the quick note keeps what's typed but not added yet (this tab only), so the Lectern and the bar share one draft. */
export const noteDraftKey = (sessionId: string) => `lectern.note.${sessionId}`

/** Adds a line with the time at the end of the session's "What happened" notes. */
export const addNoteLine = (sessionId: string, line: string) => {
  const timed = timedLine(line)
  return db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => addHappened(s, timed))
}

/** The last lines of “What happened” that the quick note added (or any last lines), newest first. */
export function lastNoteLines(happened: string | undefined, n: number) {
  return (happened ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
    .slice(-n)
    .reverse()
}

/**
 * Spotlight and free order (src/initiativeRules.ts): hands the turn to one fighter, or with no one
 * named to the next foe still up after whoever has it (the GM's turn). Whoever had the turn has their
 * conditions counted down, as Next turn does.
 */
export async function passSpotlight(edit: Edit, to: string | 'foes', system?: string) {
  const ended: string[] = []
  await edit((l, counts) => {
    const up = initiativeOrder(l.combat.combatants).filter((c) => !c.defeated)
    const now = up.find((c) => c.id === l.combat.activeId)
    let next = to === 'foes' ? undefined : up.find((c) => c.id === to)
    if (to === 'foes') {
      const foes = up.filter((c) => c.side === 'foe')
      const at = now ? foes.findIndex((c) => c.id === now.id) : -1
      next = foes[(at + 1) % Math.max(1, foes.length)]
    }
    if (!next || next.id === now?.id) return
    if (now) for (const k of tickConditions(now, { system, counts })) ended.push(`${k} on ${now.name}`)
    l.combat.activeId = next.id
    l.combat.round = Math.max(1, l.combat.round)
    if (l.rollCall?.initiative) l.rollCall = undefined
  })
  if (ended.length) toast(`${ended.join(', ')} ${ended.length === 1 ? 'has' : 'have'} run out.`)
}
