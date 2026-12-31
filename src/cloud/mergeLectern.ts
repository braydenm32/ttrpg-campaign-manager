import type { Combatant, LecternState } from '../db'
import { initiativeOrder } from '../encounters'
import { foesWinTies } from '../initiativeRules'
import { idList, mergeList, mergePart, same } from './mergeParts'

/**
 * Two devices running one session (the GM's laptop and phone, or a GM and a co-GM): what each changed at
 * the Lectern since they last agreed is kept from both (the owner's question 19, DATASAFE-7), where before
 * one device's whole fight replaced the other's. Pure sums, no database (tests/merge-lectern.spec.ts).
 *
 * The fight goes combatant by combatant and, inside one, part by part. Damage and healing add up: a hit
 * for 5 here and one for 3 there is 8, and 5 here and 5 there is 10. Only one side can say whose turn it is,
 * so the one further on wins. What this device sent itself must never come in as `theirs` alone: the caller
 * (src/cloud/ownSends.ts) starts from it.
 */

/** What a merge has to say besides its answer. */
export interface Told {
  /** Damage that went through somebody's temporary hit points only once both devices' hits were put together, by combatant (0 or less): a character's page must take it too. */
  spill: Map<string, number>
  /** Names whose hit points couldn't be worked out: the lower was kept, and the GM is told to check. */
  check: Set<string>
  /** Pictures over a map (gmScreen.pictureLayers) both devices touched and one showed, hid or deleted: who sees each now, for the GM to read. By map and layer. */
  layers: Map<string, { mapId: string; name: string; players: boolean }>
}
export const told = (): Told => ({ spill: new Map(), check: new Set(), layers: new Map() })

type Obj = Record<string, unknown>
const obj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** What changed on one side only is that side's; on both, this device's. */
const pick = <T>(b: T, m: T, t: T): T => (same(m, b) ? t : m)

/** A list of words with no doubles (who is in the scene): added on either side stays, taken off on either goes. */
function mergeWords(base: string[], mine: string[], theirs: string[], key: (s: string) => string = (s) => s) {
  const wrap = (xs: string[]) => [...new Map(xs.map((s) => [key(s), { id: key(s), s }])).values()]
  return mergeList(wrap(base), wrap(mine), wrap(theirs)).list.map((x) => x.s as string)
}
const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** “Burning 2” and “Burning 1” are one condition at two moments. */
const conditionKey = (k: string) => k.trim().replace(/\s+\d{1,2}$/, '').toLowerCase()

/** One combatant changed on both devices. */
export function mergeCombatant(b: Combatant, m: Combatant, t: Combatant, say: Told = told()): Combatant {
  const out = { ...t } as unknown as Obj
  const [B, M, T] = [b, m, t] as unknown as Obj[]
  for (const k of new Set([...Object.keys(B), ...Object.keys(M), ...Object.keys(T)])) {
    const v = pick(B[k], M[k], T[k])
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  // The number and where it came from go together; a number typed on one device isn't lost to one cleared on the other.
  const initOf = (c: Combatant) => ({ init: c.init, initFrom: c.initFrom, initAnswer: c.initAnswer })
  const init = pick(initOf(b), initOf(m), initOf(t))
  const said = init.init === null && !same(initOf(t), initOf(b)) ? initOf(t) : init
  for (const [k, v] of Object.entries(said)) {
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  out.conditions = mergeWords(words(b.conditions), words(m.conditions), words(t.conditions), conditionKey)
  bothHitPoints(out, b, m, t, say)
  return out as unknown as Combatant
}

/**
 * Hit points and temporary ones, changed on both devices: one sum over the two together, so damage that only
 * both hits together carry through the temporary ones comes off the hit points. (With only the most typed in,
 * that is what they start from, as in `hurt`.) What no sum can settle keeps the lower number and is told.
 */
function bothHitPoints(out: Obj, b: Combatant, m: Combatant, t: Combatant, say: Told) {
  const temp = (c: Combatant) => c.tempHp ?? 0
  const moved = (c: Combatant) => !same(c.hp ?? null, b.hp ?? null) || temp(c) !== temp(b)
  if (!moved(m) || !moved(t)) return
  const lower = (x: number, y: number) => {
    if (x !== y) say.check.add(m.name)
    return Math.min(x, y)
  }
  // Given on both: temporary hit points don't stack. Otherwise what each took off (or gave) adds up.
  const given = temp(m) > temp(b) && temp(t) > temp(b)
  const left = given ? lower(temp(m), temp(t)) : temp(m) + temp(t) - temp(b)
  if (left > 0) out.tempHp = left
  else delete out.tempHp
  const spill = Math.min(0, left)
  const had = b.hp ?? b.maxHp
  // Not typed in yet stands for the most; cleared on one device isn't a hit, so the other's number stays.
  const now = (c: Combatant) => (num(c.hp) ? c.hp : b.hp == null && num(had) ? had : undefined)
  const [mine, theirs] = [now(m), now(t)]
  if (mine === undefined || theirs === undefined) {
    const one = mine ?? theirs
    if (one !== undefined) out.hp = one
    return
  }
  if (!num(had)) {
    out.hp = lower(mine, theirs)
    return
  }
  if (spill) say.spill.set(m.id, (say.spill.get(m.id) ?? 0) + spill)
  if (m.hp == null && t.hp == null && !spill) return
  const most = Math.max(had, mine, theirs, num(out.maxHp) ? out.maxHp : 0)
  const hp = Math.min(most, Math.max(0, mine + theirs - had + spill))
  out.hp = hp
  // Down for one of them, and healed by the other: not down. And two hits that only together bring a foe to 0 do.
  if (out.defeated && hp > 0 && (mine === 0 || theirs === 0)) out.defeated = false
  else if (hp === 0 && had > 0 && m.side === 'foe') out.defeated = true
}

type Combat = LecternState['combat']
const isCombat = (v: unknown): v is Combat => obj(v) && num(v.round) && idList(v.combatants)

/** The fight, changed on both devices. */
export function mergeCombat(base: Combat, mine: Combat, theirs: Combat, say: Told = told()): Combat {
  const ended = (c: Combat) => base.combatants.length > 0 && !c.combatants.some((x) => base.combatants.some((y) => y.id === x.id))
  // End fight on one device ends it, whatever a last press on the other changed in it.
  if (ended(mine) !== ended(theirs)) return ended(mine) ? mine : theirs
  const by = (c: Combat) => new Map(c.combatants.map((x) => [x.id, x]))
  const [B, M, T] = [by(base), by(mine), by(theirs)]
  const { list } = mergeList(base.combatants as never, mine.combatants as never, theirs.combatants as never)
  const combatants = (list as unknown as Combatant[]).map((x) => {
    const [b, m, t] = [B.get(x.id), M.get(x.id), T.get(x.id)]
    // (The same change on both is two changes as far as hit points go, so equal rows are put together too.)
    if (b && m && t && !same(m, b) && !same(t, b)) return mergeCombatant(b, m, t, say)
    // No shared start to count from: nobody can say which hits are in which number.
    if (!b && num(m?.hp) && num(t?.hp) && m.hp !== t.hp) {
      say.check.add(x.name)
      return { ...x, hp: Math.min(m.hp, t.hp) }
    }
    return x
  })
  const out: Combat = { round: 0, combatants }
  const rule = pick(base.rule, mine.rule, theirs.rule)
  if (rule !== undefined) out.rule = rule
  // Whose turn it is and the round are one thing. Moved on both: the one further on, so nobody is given a turn twice.
  const turn = (c: Combat) => ({ round: c.round, activeId: c.activeId })
  const order = initiativeOrder(combatants, foesWinTies(out))
  const at = (c: Combat) => c.round * 1000 + order.findIndex((x) => x.id === c.activeId)
  const lead = same(turn(mine), turn(base)) ? theirs : same(turn(theirs), turn(base)) || at(mine) >= at(theirs) ? mine : theirs
  out.round = lead.round
  if (lead.activeId !== undefined) out.activeId = lead.activeId
  // It was somebody the other device has just brought down, or taken out: on to the next one still up.
  if (out.activeId !== undefined && !combatants.some((x) => x.id === out.activeId && !x.defeated)) {
    const from = order.findIndex((x) => x.id === out.activeId)
    const next = order.slice(from + 1).find((x) => !x.defeated)
    const first = next ?? order.find((x) => !x.defeated)
    if (first) {
      out.activeId = first.id
      if (!next && from >= 0) out.round++
    } else delete out.activeId
  }
  // The marker waits at the top for late numbers only while nobody has pressed Next on either device.
  if (lead.opening && out.activeId === lead.opening && (base.opening === undefined || (mine.opening && theirs.opening))) out.opening = lead.opening
  return out
}

/** One countdown changed on both: its name, hidden or not, and the time (running to `endsAt`, or paused with `left`: one thing) each on their own. */
function mergeTimer(b: Obj, m: Obj, t: Obj): Obj {
  const { endsAt: _e, left: _l, ...rest } = mergePart(b, m, t).value as Obj
  const time = (x: Obj) => ({ endsAt: x.endsAt, left: x.left })
  const { endsAt, left } = pick(time(b), time(m), time(t))
  return { ...rest, ...(endsAt === undefined ? {} : { endsAt }), ...(left === undefined ? {} : { left }) }
}

/**
 * What a session's Lectern holds (the scene, the fight, the dice, the timers…), changed on both devices.
 * Where both changed the very same thing in a way that can't be put together, this device's stays and
 * nobody is asked: it is play passing by.
 */
export function mergeLectern(base: unknown, mine: unknown, theirs: unknown, say: Told = told()): unknown {
  if (same(mine, base)) return theirs
  if (same(theirs, base)) return mine
  if (!obj(mine) || !obj(theirs)) return mine ?? theirs
  const B: Obj = obj(base) ? base : {}
  const out: Obj = {}
  // The scene being played is one thing: its place, its words and which planned scene it is.
  const scene = (l: Obj) => ({ sceneId: l.sceneId, sceneText: l.sceneText, planSceneId: l.planSceneId })
  const moved = (l: Obj) => !same(l.planSceneId, B.planSceneId) || !same(l.sceneId, B.sceneId)
  const SCENE = Object.keys(scene({}))
  // One moved on to another scene while the other wrote in the old one: the new scene is where the table is.
  const led = moved(theirs) && !moved(mine) ? theirs : same(scene(mine), scene(B)) ? theirs : mine
  for (const [k, v] of Object.entries(scene(led))) if (v !== undefined) out[k] = v
  for (const k of new Set([...Object.keys(B), ...Object.keys(mine), ...Object.keys(theirs)])) {
    if (SCENE.includes(k)) continue
    const [b, m, t] = [B[k], mine[k], theirs[k]]
    const v = (() => {
      if (same(m, b)) return t
      if (same(t, b)) return m
      if (k === 'combat') {
        const none = { round: 0, combatants: [] }
        return isCombat(m) && isCombat(t) ? mergeCombat(isCombat(b) ? b : none, m, t, say) : m
      }
      if (same(m, t)) return m
      // Who is there belongs to the scene: somebody put in the old one doesn't walk into the new one.
      if (k === 'presentIds') return moved(led) ? led[k] : mergeWords(words(b), words(m), words(t))
      // Rolls cleared on one device stay cleared; what the other rolled meanwhile is there.
      if (k === 'rolls' && idList(m) && idList(t)) return mergeList(idList(b) ? b : [], m, t).list.sort((x, y) => Number(y.at ?? 0) - Number(x.at ?? 0)).slice(0, 30)
      if (k === 'timers' && idList(m) && idList(t)) {
        const [was, here, there] = [idList(b) ? b : [], m, t].map((xs) => new Map(xs.map((x) => [x.id, x])))
        return mergeList(idList(b) ? b : [], m, t).list.map((x) => {
          const [bb, mm, tt] = [was.get(x.id), here.get(x.id), there.get(x.id)]
          return bb && mm && tt ? mergeTimer(bb, mm, tt) : x
        })
      }
      // Two journeys to different places are never mixed.
      if (k === 'journey' && obj(m) && obj(t) && !(m.to === t.to && m.toId === t.toId)) return m
      // The same call for a roll, answered in both places; another one asked meanwhile is the newer of the two.
      if (k === 'rollCall' && obj(m) && obj(t)) {
        if (m.id !== t.id) return Number(t.at ?? 0) > Number(m.at ?? 0) ? t : m
        return mergePart(obj(b) && b.id === m.id ? b : { ...m, answers: [] }, m, t).value
      }
      if (k === 'speaking' && obj(m) && obj(t)) return Number(t.at ?? 0) > Number(m.at ?? 0) ? t : m
      return mergePart(b ?? (Array.isArray(m) ? [] : obj(m) ? {} : undefined), m, t).value
    })()
    if (v !== undefined) out[k] = v
  }
  return out
}
