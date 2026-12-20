import { blankLectern, db, type Combatant, type Entity, type Pin } from './db'
import { addCombatants, fromEntity } from './encounters'
import { cleanToken, fighterOf, sideOf } from './mapTokens'

/**
 * "Start a fight with the tokens here" in the GM's Tokens panel (the owner's 11a, MAPSPLAY-8): the
 * tokens already on a map become the fight's combatants in the session being played or prepared, each
 * token standing for its own (`token.fighter`, read by `fighterOf`), so nobody is added twice. The other
 * way from "Add a token" › Tonight's combatants, which puts a token down for a combatant. It writes the
 * session's fight as the Lectern does (addCombatants: two Glass-spiders become "Glass-spider" and
 * "Glass-spider 2") and nothing new on a pin: only the token's own `fighter`, and its label numbered
 * the same way when players already know it by that name.
 */

/** The tokens of a map that stand for no combatant of this fight (the party marker is no token). */
export const loneTokens = <P extends Pick<Pin, 'token' | 'entityId' | 'kind' | 'party'>>(tokens: P[], fighters: Combatant[]) =>
  tokens.filter((t) => !!t.token && t.kind === 'point' && !t.party && !fighterOf(t, fighters))

/**
 * Makes a combatant of every lone token on the map, in one write of the session and its pins, with one
 * Undo that takes those combatants out again and puts each token back as it was. `pages`: the GM's pages
 * by id (a token's page gives the combatant its hit points and armour, as the Lectern's Add does).
 */
export async function fightFromTokens(sessionId: string, mapId: string, pages: Map<string, Entity>) {
  return db.transaction('rw', db.sessions, db.pins, async () => {
    const session = await db.sessions.get(sessionId)
    if (!session) return undefined
    const lectern = { ...blankLectern(), ...session.lectern }
    const combat = { ...lectern.combat, combatants: [...lectern.combat.combatants] }
    const pins = (await db.pins.where({ mapId }).toArray()).sort((a, b) => (a.position?.[0] ?? 0) - (b.position?.[0] ?? 0) || (a.position?.[1] ?? 0) - (b.position?.[1] ?? 0))
    const lone = loneTokens(pins, combat.combatants)
    if (!lone.length) return { count: 0, undo: async () => {} }
    const was = combat.combatants.length
    const l = { ...lectern, combat }
    const bases = lone.map((t) => {
      const page = t.entityId ? pages.get(t.entityId) : undefined
      const side = sideOf(t.token!.side)
      const base = page ? fromEntity(page) : { name: t.label?.trim() || 'Token', init: null, side, conditions: [] }
      return { ...base, side: page?.type === 'pc' ? 'pc' : side }
    })
    addCombatants(l, bases)
    const made = combat.combatants.slice(was)
    const before = new Map(lone.map((t) => [t.id, { token: t.token, label: t.label }]))
    for (const [i, t] of lone.entries()) {
      const c = made[i]
      // (numbered as the Lectern numbers it, but only where players already know it by the plain name)
      const relabel = t.label?.trim() === bases[i].name.trim() && c.name !== bases[i].name
      await db.pins.update(t.id, { token: cleanToken({ ...t.token!, fighter: c.id }), ...(relabel ? { label: c.name.slice(0, 80) } : {}) })
    }
    await db.sessions.update(sessionId, { lectern: l })
    const ids = new Set(made.map((c) => c.id))
    return {
      count: made.length,
      undo: () =>
        db.transaction('rw', db.sessions, db.pins, async () => {
          const s = await db.sessions.get(sessionId)
          if (s?.lectern) {
            const cs = s.lectern.combat.combatants.filter((c) => !ids.has(c.id))
            const turnGone = !!s.lectern.combat.activeId && ids.has(s.lectern.combat.activeId)
            await db.sessions.update(sessionId, { lectern: { ...s.lectern, combat: { ...s.lectern.combat, combatants: cs, ...(turnGone ? { activeId: undefined } : {}) } } })
          }
          for (const [id, b] of before) {
            const now = await db.pins.get(id)
            if (!now?.token || !ids.has(now.token.fighter ?? '')) continue
            // Only the tie goes back (and the name, if this gave it one and nobody changed it since): a size or a side changed meanwhile stays.
            const c = made.find((m) => m.id === now.token!.fighter)
            const named = now.label !== b.label && !!c && now.label === c.name.slice(0, 80)
            await db.pins.update(id, { token: cleanToken({ ...now.token, fighter: b.token?.fighter }), ...(named ? { label: b.label } : {}) })
          }
        }),
    }
  })
}
